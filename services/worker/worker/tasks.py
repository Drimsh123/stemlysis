"""Separation job task (Phase 4).

State flow: queued -> processing -> completed | failed.
Credits: reserved by the API, debited here only after real stems are
stored, released exactly once on a qualifying failure (FR-024).
Transient infrastructure errors are retried by Celery (bounded);
configuration errors are not retried and fail the job honestly.
"""
from __future__ import annotations

import os
import pathlib
import tempfile
from datetime import datetime, timedelta, timezone

from stemlysis_common.config import Settings
from stemlysis_common.domain import assert_transition
from stemlysis_common.errors import ConfigError
from stemlysis_common.logging_utils import get_logger, log_event
from stemlysis_common.repository import get_repository, new_id, now_iso
from stemlysis_common.storage import get_storage

from .demucs_runner import probe_duration_seconds, run_demucs

logger = get_logger("stemlysis.worker")


class TransientJobError(RuntimeError):
    """Retryable infrastructure failure (storage/network blip)."""


def _fail(repo, job: dict, code: str, message: str) -> dict:
    if job.get("reserved_credits"):
        repo.release_reserved(job["user_id"], int(job["reserved_credits"]),
                              job["id"], f"release:{job['id']}")
    updated = repo.update_job(job["id"], {
        "status": "failed", "error_code": code, "error_message": message})
    repo.audit(job["user_id"], "job.failed", "job", job["id"], {"error_code": code})
    log_event(logger, "job_failed", job_id=job["id"], error_code=code)
    return updated


def process_job(job_id: str, settings: Settings | None = None, repo=None, storage=None) -> dict:
    settings = settings or Settings()
    repo = repo or get_repository(settings)
    job = repo.get_job(job_id)
    if not job:
        raise ValueError(f"Job {job_id} does not exist")
    if job["status"] == "completed":
        return job  # idempotent replay
    if job["status"] in ("failed", "cancelled"):
        return job
    if job["status"] == "queued":
        assert_transition("queued", "processing")
        job = repo.update_job(job_id, {"status": "processing", "error_code": None,
                                       "error_message": None})
    elif job["status"] != "processing":
        return _fail(repo, job, "invalid_state",
                     "This job was not queued for processing.")
    # status == processing on a retry: resume rather than fail.
    try:
        storage = storage or get_storage(settings)
        if storage.is_mock:
            raise ConfigError("Object storage (dev mock has no real files to separate)")
        with tempfile.TemporaryDirectory(prefix="stemlysis-") as tmp:
            suffix = pathlib.Path(job["original_filename"]).suffix or ".audio"
            source_path = str(pathlib.Path(tmp) / f"source{suffix}")
            try:
                storage.download_to(job["source_key"], source_path)
            except ConfigError:
                raise
            except Exception as exc:
                raise TransientJobError("Could not download the source track") from exc
            duration = probe_duration_seconds(source_path)
            if duration > settings.limits.max_duration_seconds:
                return _fail(repo, job, "duration_too_long",
                             "That track is longer than the current limit. Your credits were returned.")
            outputs = run_demucs(source_path, tmp, job["mode"], settings.demucs_model)
            expires = (datetime.now(timezone.utc)
                       + timedelta(days=settings.retention_days)).isoformat()
            existing = {s["stem_type"] for s in repo.list_stems(job_id)}
            new_stems = []
            for stem_type, path in outputs.items():
                if stem_type in existing:
                    continue
                key = f"stems/{job['user_id']}/{job_id}/{stem_type}.wav"
                try:
                    size = storage.upload_from(path, key, "audio/wav")
                except Exception as exc:
                    raise TransientJobError("Could not store a generated stem") from exc
                new_stems.append({
                    "id": new_id(), "job_id": job_id, "user_id": job["user_id"],
                    "stem_type": stem_type, "object_key": key,
                    "duration_seconds": probe_duration_seconds(path),
                    "size_bytes": size, "codec": "wav", "expires_at": expires})
            if new_stems:
                repo.insert_stems(new_stems)
        if job.get("reserved_credits"):
            repo.debit_reserved(job["user_id"], int(job["reserved_credits"]),
                                job_id, f"debit:{job_id}")
        updated = repo.update_job(job_id, {
            "status": "completed", "completed_at": now_iso(),
            "error_code": None, "error_message": None})
        repo.audit(job["user_id"], "job.completed", "job", job_id, {"mode": job["mode"]})
        log_event(logger, "job_completed", job_id=job_id, mode=job["mode"])
        return updated
    except ConfigError as exc:
        return _fail(repo, job, "not_configured",
                     f"{exc.service} is not configured yet, so this job could not run. "
                     "Your credits were returned.")
    except TransientJobError:
        raise  # Celery retries, bounded; credits stay reserved meanwhile
    except ValueError as exc:
        return _fail(repo, job, "invalid_audio", f"{exc} Your credits were returned.")
    except Exception as exc:  # model/runtime failure: honest failure, credits back
        log_event(logger, "job_error", job_id=job_id, error=str(exc)[:300])
        return _fail(repo, job, "processing_failed",
                     "Separation failed on our side. Your credits were returned.")


try:
    from celery import Celery

    _settings = Settings()
    celery_app = Celery(
        "stemlysis",
        broker=_settings.redis_url or "redis://localhost:6379/0",
        backend=_settings.redis_url or "redis://localhost:6379/0")
    celery_app.conf.update(
        task_default_queue="stemlysis",
        task_acks_late=True,
        task_reject_on_worker_lost=True,
        worker_prefetch_multiplier=1,
    )

    @celery_app.task(name="stemlysis.process_job", bind=True,
                     autoretry_for=(TransientJobError,), retry_backoff=True,
                     retry_kwargs={"max_retries": 3})
    def process_job_task(self, job_id: str):
        return process_job(job_id)

except ImportError:  # Celery not installed: pure logic/tests still import.
    celery_app = None
    process_job_task = None
