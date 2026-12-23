"""Retention cleanup (FR-031).

Deletes expired stem objects and expired source uploads, then marks
the rows so job history can show retained vs expired honestly.
Dry-run by default; pass --execute to actually delete.

  PYTHONPATH=services/common:services/worker python -m worker.retention
  PYTHONPATH=services/common:services/worker python -m worker.retention --execute
"""
from __future__ import annotations

import argparse

from stemlysis_common.config import Settings
from stemlysis_common.logging_utils import get_logger, log_event
from stemlysis_common.repository import get_repository, now_iso
from stemlysis_common.storage import get_storage

logger = get_logger("stemlysis.retention")


def cleanup_expired(settings: Settings, repo, storage, execute: bool = False) -> dict:
    now = now_iso()
    stems = repo.expired_stems(now)
    jobs = [j for j in repo.admin_list_jobs(limit=500)
            if j.get("expires_at") and j["expires_at"] < now and not j.get("source_deleted_at")]
    result = {"expired_stems": len(stems), "expired_sources": len(jobs),
              "executed": execute, "mock": repo.is_mock}
    if not execute:
        return result
    for stem in stems:
        storage.delete(stem["object_key"])
    if stems:
        repo.mark_stems_deleted([s["id"] for s in stems])
    for job in jobs:
        storage.delete(job["source_key"])
        repo.update_job(job["id"], {"source_deleted_at": now})
    log_event(logger, "retention_cleanup", **result)
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description="Delete expired Stemlysis audio")
    parser.add_argument("--execute", action="store_true",
                        help="Actually delete. Without this flag it only reports counts.")
    args = parser.parse_args()
    settings = Settings()
    result = cleanup_expired(settings, get_repository(settings),
                             get_storage(settings), execute=args.execute)
    print(result)


if __name__ == "__main__":
    main()
