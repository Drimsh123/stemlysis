"""Stemlysis API (Phase 3, 5, 6, 7).

FastAPI service. Every external dependency (Supabase, R2, Redis,
Paystack) is env-configured; when one is missing the affected route
returns a clear 503 config error instead of a fake success. The only
mock path is STEMLYSIS_DEV_MOCK=1, and it labels itself as mock.

Run locally (from repo root):
  PYTHONPATH=services/common:services/api uvicorn app.main:app --reload --port 8000
"""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import time
import urllib.error
import urllib.request
import zipfile
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from stemlysis_common.auth import AuthError, AuthUser, verify_token
from stemlysis_common.config import Settings
from stemlysis_common.domain import (
    assert_transition,
    credit_cost,
    paystack_signature_valid,
    sniff_audio_format,
    stems_for_mode,
    validate_upload_metadata,
    webhook_event_key,
)
from stemlysis_common.errors import ConfigError, InsufficientCreditsError, NotFoundError
from stemlysis_common.logging_utils import get_logger, log_event
from stemlysis_common.repository import get_repository, new_id, now_iso
from stemlysis_common.storage import get_storage

logger = get_logger("stemlysis.api")

if os.getenv("SENTRY_DSN"):
    try:
        import sentry_sdk
        sentry_sdk.init(dsn=os.environ["SENTRY_DSN"], traces_sample_rate=0.0)
    except ImportError:
        logger.warning("SENTRY_DSN is set but sentry-sdk is not installed")

app = FastAPI(title="Stemlysis API", version="0.2.0")
_settings = Settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(_settings.cors_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def security_and_logging(request: Request, call_next):
    started = time.time()
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Cache-Control"] = "no-store"
    log_event(logger, "http_request", method=request.method, path=request.url.path,
              status=response.status_code, ms=round((time.time() - started) * 1000))
    return response


# --- errors ---------------------------------------------------------------
@app.exception_handler(ConfigError)
async def config_error_handler(_request: Request, exc: ConfigError):
    return JSONResponse(status_code=503, content={
        "detail": f"{exc.service} is not configured yet. This feature is not live.",
        "code": "config_not_ready", "service": exc.service})


@app.exception_handler(AuthError)
async def auth_error_handler(_request: Request, exc: AuthError):
    return JSONResponse(status_code=401, content={"detail": str(exc), "code": "unauthorized"})


@app.exception_handler(InsufficientCreditsError)
async def credits_error_handler(_request: Request, _exc: InsufficientCreditsError):
    return JSONResponse(status_code=402, content={
        "detail": "Not enough credits for this job.", "code": "insufficient_credits"})


@app.exception_handler(NotFoundError)
async def not_found_handler(_request: Request, _exc: NotFoundError):
    return JSONResponse(status_code=404, content={"detail": "Not found.", "code": "not_found"})


@app.exception_handler(ValueError)
async def value_error_handler(_request: Request, exc: ValueError):
    return JSONResponse(status_code=422, content={"detail": str(exc), "code": "invalid_request"})


# --- helpers ---------------------------------------------------------------
_rate_windows: dict[str, deque] = defaultdict(deque)


def rate_limit(key: str, settings: Settings) -> None:
    now = time.time()
    window = _rate_windows[key]
    while window and window[0] < now - 60:
        window.popleft()
    if len(window) >= settings.rate_limit_per_minute:
        raise ValueError("Too many requests. Wait a minute and try again.")
    window.append(now)


def current_user(request: Request, settings: Settings) -> AuthUser:
    header = request.headers.get("authorization", "")
    if not header.lower().startswith("bearer "):
        raise AuthError("Sign in to continue")
    return verify_token(header[7:].strip(), settings)


def owned_job(repo, user: AuthUser, job_id: str) -> dict:
    job = repo.get_job(job_id)
    if not job or job["user_id"] != user.id:
        raise NotFoundError("Job not found")
    return job


def public_job(job: dict) -> dict:
    return {k: job.get(k) for k in (
        "id", "original_filename", "duration_seconds", "mode", "model_id", "status",
        "reserved_credits", "error_code", "error_message", "expires_at",
        "completed_at", "created_at", "updated_at")}


def public_stem(stem: dict) -> dict:
    expired = bool(stem.get("deleted_at")) or (
        bool(stem.get("expires_at")) and stem["expires_at"] < now_iso())
    return {**{k: stem.get(k) for k in (
        "id", "job_id", "stem_type", "duration_seconds", "size_bytes", "codec",
        "expires_at", "created_at")}, "expired": expired}


def safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", name).strip("-.")
    return cleaned or "track"


def enqueue_job(settings: Settings, job_id: str) -> str:
    """Returns 'queued', 'mock' or raises ConfigError. Never fakes a queue."""
    if not settings.queue_configured:
        if settings.dev_mock:
            return "mock"
        raise ConfigError("Job queue (Redis)")
    try:
        from celery import Celery
    except ImportError as exc:
        raise ConfigError("Job queue client (Celery)") from exc
    celery_app = Celery("stemlysis", broker=settings.redis_url, backend=settings.redis_url)
    celery_app.send_task("stemlysis.process_job", args=[job_id], queue="stemlysis")
    return "queued"


# --- request models ---------------------------------------------------------
class PresignRequest(BaseModel):
    file_name: str = Field(min_length=1, max_length=255)
    content_type: str = Field(min_length=1, max_length=128)
    size_bytes: int = Field(gt=0)
    duration_seconds: float | None = Field(default=None, gt=0)


class CompleteUploadRequest(BaseModel):
    source_key: str = Field(min_length=1, max_length=512)
    file_name: str = Field(min_length=1, max_length=255)
    size_bytes: int = Field(gt=0)
    duration_seconds: float | None = Field(default=None, gt=0)


class CreateJobRequest(BaseModel):
    source_key: str = Field(min_length=1, max_length=512)
    original_filename: str = Field(min_length=1, max_length=255)
    duration_seconds: float = Field(gt=0)
    mode: str
    idempotency_key: str = Field(min_length=8, max_length=128)


class InitializePaymentRequest(BaseModel):
    pack_id: str = Field(min_length=1, max_length=64)


# --- health -----------------------------------------------------------------
@app.get("/health")
def health():
    return {"status": "ok", "service": "stemlysis-api"}


@app.get("/ready")
def ready():
    settings = Settings()
    checks = settings.readiness()
    live_ready = all(checks[k] for k in ("database", "auth", "storage", "queue"))
    return {"status": "ready" if live_ready else "not_configured",
            "configured": checks,
            "note": "dev_mock is a local mock only and is never production-ready."
            if settings.dev_mock else None}


# --- uploads and jobs ---------------------------------------------------------
@app.post("/api/v1/uploads/presign")
def presign_upload(body: PresignRequest, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    rate_limit(f"upload:{user.id}", settings)
    check = validate_upload_metadata(body.file_name, body.content_type,
                                     body.size_bytes, body.duration_seconds, settings.limits)
    if not check.ok:
        raise ValueError(check.message or "Invalid file")
    storage = get_storage(settings)
    key = f"uploads/{user.id}/{new_id()}/{safe_filename(body.file_name)}"
    return {"source_key": key, "upload_url": storage.presign_put(key, body.content_type),
            "expires_in_seconds": settings.signed_url_ttl_seconds,
            "mock": storage.is_mock,
            "warning": "Dev mock URL. No file is stored." if storage.is_mock else None}


@app.post("/api/v1/uploads/complete")
def complete_upload(body: CompleteUploadRequest, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    if not body.source_key.startswith(f"uploads/{user.id}/"):
        raise NotFoundError("Upload not found")
    check = validate_upload_metadata(body.file_name, None, body.size_bytes,
                                     body.duration_seconds, settings.limits)
    if not check.ok:
        raise ValueError(check.message or "Invalid file")
    storage = get_storage(settings)
    if storage.is_mock:
        return {"source_key": body.source_key, "verified": False, "mock": True,
                "warning": "Dev mock: the object was not stored or verified."}
    head = storage.head(body.source_key)
    if not head:
        raise ValueError("The uploaded file could not be found in storage. Upload it again.")
    if head["size_bytes"] != body.size_bytes or head["size_bytes"] > settings.limits.max_file_bytes:
        raise ValueError("The uploaded file size does not match. Upload it again.")
    sniffed = sniff_audio_format(storage.get_head_bytes(body.source_key))
    if sniffed is None or (sniffed != check.format and not (check.format == "m4a" and sniffed == "m4a")):
        raise ValueError("That file does not look like a supported audio file.")
    return {"source_key": body.source_key, "verified": True, "format": sniffed, "mock": False}


@app.post("/api/v1/jobs")
def create_job(body: CreateJobRequest, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    rate_limit(f"jobs:{user.id}", settings)
    stems_for_mode(body.mode)  # 422 on unknown mode
    if not body.source_key.startswith(f"uploads/{user.id}/"):
        raise NotFoundError("Upload not found")
    check = validate_upload_metadata(body.original_filename, None, 1,
                                     body.duration_seconds, settings.limits)
    if not check.ok:
        raise ValueError(check.message or "Invalid file")
    repo = get_repository(settings)
    existing = repo.find_job_by_idempotency(user.id, body.idempotency_key)
    if existing:
        return {"job": public_job(existing), "duplicate": True, "mock": repo.is_mock}
    cost = credit_cost(body.duration_seconds, body.mode, settings.credit_rates)
    expires = (datetime.now(timezone.utc) + timedelta(days=settings.retention_days)).isoformat()
    job = repo.create_job({
        "id": new_id(), "user_id": user.id, "source_key": body.source_key,
        "original_filename": body.original_filename, "duration_seconds": body.duration_seconds,
        "mode": body.mode, "model_id": settings.demucs_model, "status": "uploaded",
        "idempotency_key": body.idempotency_key, "reserved_credits": cost,
        "error_code": None, "error_message": None, "expires_at": expires,
        "completed_at": None})
    try:
        repo.reserve_credits(user.id, cost, job["id"], f"reserve:{job['id']}")
    except InsufficientCreditsError:
        repo.update_job(job["id"], {"status": "failed", "error_code": "insufficient_credits",
                                    "error_message": "Not enough credits for this job."})
        raise
    assert_transition("uploaded", "queued")
    job = repo.update_job(job["id"], {"status": "queued"})
    try:
        queue_state = enqueue_job(settings, job["id"])
    except ConfigError:
        repo.release_reserved(user.id, cost, job["id"], f"release:{job['id']}")
        repo.update_job(job["id"], {"status": "failed", "error_code": "queue_not_configured",
                                    "error_message": "Processing is not configured yet. Your credits were returned."})
        raise
    repo.audit(user.id, "job.created", "job", job["id"], {"mode": body.mode, "credits": cost})
    return {"job": public_job(job), "credit_cost": cost, "queue": queue_state,
            "mock": repo.is_mock,
            "warning": "Dev mock: no worker will process this job." if queue_state == "mock" else None}


@app.get("/api/v1/jobs")
def list_jobs(request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    return {"jobs": [public_job(j) for j in repo.list_jobs(user.id)], "mock": repo.is_mock}


@app.get("/api/v1/jobs/{job_id}")
def get_job(job_id: str, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    return {"job": public_job(owned_job(repo, user, job_id)), "mock": repo.is_mock}


@app.post("/api/v1/jobs/{job_id}/cancel")
def cancel_job(job_id: str, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    job = owned_job(repo, user, job_id)
    assert_transition(job["status"], "cancelled")
    if job.get("reserved_credits"):
        repo.release_reserved(user.id, int(job["reserved_credits"]), job_id, f"release:{job_id}")
    job = repo.update_job(job_id, {"status": "cancelled"})
    repo.audit(user.id, "job.cancelled", "job", job_id)
    return {"job": public_job(job), "mock": repo.is_mock}


@app.get("/api/v1/jobs/{job_id}/stems")
def list_stems(job_id: str, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    owned_job(repo, user, job_id)
    return {"stems": [public_stem(s) for s in repo.list_stems(job_id)], "mock": repo.is_mock}


@app.post("/api/v1/stems/{stem_id}/download")
def download_stem(stem_id: str, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    rate_limit(f"download:{user.id}", settings)
    repo = get_repository(settings)
    stem = repo.get_stem(stem_id)
    if not stem or stem["user_id"] != user.id:
        raise NotFoundError("Stem not found")
    if public_stem(stem)["expired"]:
        raise ValueError("This stem has expired and is no longer available.")
    storage = get_storage(settings)
    name = f"{stem['stem_type']}.wav"
    repo.audit(user.id, "stem.download_url_issued", "stem", stem_id)
    return {"url": storage.presign_get(stem["object_key"], name),
            "expires_in_seconds": settings.signed_url_ttl_seconds, "mock": storage.is_mock}


@app.post("/api/v1/jobs/{job_id}/zip")
def zip_job(job_id: str, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    rate_limit(f"zip:{user.id}", settings)
    repo = get_repository(settings)
    job = owned_job(repo, user, job_id)
    if job["status"] != "completed":
        raise ValueError("Stems are only available after the job completes.")
    stems = [s for s in repo.list_stems(job_id) if not public_stem(s)["expired"]]
    if not stems:
        raise ValueError("These stems have expired and are no longer available.")
    storage = get_storage(settings)
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for stem in stems:
            archive.writestr(f"{stem['stem_type']}.wav", storage.read_bytes(stem["object_key"]))
    key = f"exports/{user.id}/{job_id}/stemlysis-{job_id[:8]}.zip"
    storage.upload_bytes(buffer.getvalue(), key, "application/zip")
    repo.audit(user.id, "job.zip_created", "job", job_id)
    return {"url": storage.presign_get(key, "stemlysis-stems.zip"),
            "expires_in_seconds": settings.signed_url_ttl_seconds, "mock": storage.is_mock}


# --- credits and payments -----------------------------------------------------
@app.get("/api/v1/credits")
def credits(request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    account = repo.get_account(user.id) or {"available_balance": 0, "reserved_balance": 0}
    return {"available_balance": account["available_balance"],
            "reserved_balance": account["reserved_balance"], "mock": repo.is_mock,
            "rates": {"two_stem_per_minute": settings.credit_rates.two_stem_per_minute,
                      "four_stem_per_minute": settings.credit_rates.four_stem_per_minute},
            "note": "Credit rates are provisional until processing costs are measured. No money price is published here."}


@app.get("/api/v1/credits/ledger")
def credit_ledger(request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    entries = [{k: e.get(k) for k in ("id", "job_id", "payment_id", "entry_type",
                                      "amount", "created_at")} for e in repo.list_ledger(user.id)]
    return {"entries": entries, "mock": repo.is_mock}


@app.get("/api/v1/payments/packs")
def payment_packs(request: Request):
    settings = Settings()
    current_user(request, settings)
    packs = settings.credit_packs()
    return {"packs": [{"id": p.id, "credits": p.credits, "amount_minor": p.amount_minor,
                       "currency": p.currency} for p in packs],
            "live": settings.payments_configured,
            "note": None if settings.payments_configured else
            "Payments are not live yet. No pack can be bought until Paystack and pack pricing are configured."}


@app.get("/api/v1/payments")
def list_payments(request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    payments = [{k: p.get(k) for k in ("id", "provider", "provider_reference", "pack_id",
                                       "credits", "amount_minor", "currency", "status",
                                       "created_at")} for p in repo.list_payments(user.id)]
    return {"payments": payments, "mock": repo.is_mock}


@app.post("/api/v1/payments/initialize")
def initialize_payment(body: InitializePaymentRequest, request: Request):
    settings = Settings()
    user = current_user(request, settings)
    rate_limit(f"payments:{user.id}", settings)
    if not settings.payments_configured:
        raise ConfigError("Payments (Paystack)")
    pack = next((p for p in settings.credit_packs() if p.id == body.pack_id), None)
    if pack is None:
        raise ValueError("That credit pack does not exist.")
    if not user.email:
        raise ValueError("Your account has no email address for the payment receipt.")
    repo = get_repository(settings)
    reference = f"stemlysis-{new_id()}"
    payment = repo.create_payment({
        "id": new_id(), "user_id": user.id, "provider": "paystack",
        "provider_reference": reference, "pack_id": pack.id, "credits": pack.credits,
        "amount_minor": pack.amount_minor, "currency": pack.currency, "status": "pending",
        "metadata": {}})
    payload = json.dumps({
        "email": user.email, "amount": pack.amount_minor, "currency": pack.currency,
        "reference": reference, "callback_url": settings.paystack_callback_url or None,
        "metadata": {"user_id": user.id, "pack_id": pack.id, "credits": pack.credits},
    }).encode()
    req = urllib.request.Request(
        "https://api.paystack.co/transaction/initialize", data=payload, method="POST",
        headers={"Authorization": f"Bearer {settings.paystack_secret_key}",
                 "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            result = json.loads(resp.read())
        authorization_url = result["data"]["authorization_url"]
    except Exception as exc:
        repo.update_payment(payment["id"], {"status": "failed"})
        raise ValueError("The payment provider could not start checkout. No credits were granted.") from exc
    repo.audit(user.id, "payment.initialized", "payment", payment["id"], {"pack_id": pack.id})
    return {"authorization_url": authorization_url, "reference": reference, "mock": False}


@app.post("/api/v1/payments/webhook")
async def paystack_webhook(request: Request,
                           x_paystack_signature: str | None = Header(default=None)):
    settings = Settings()
    if not settings.paystack_secret_key:
        raise ConfigError("Payments (Paystack)")
    raw = await request.body()
    if not paystack_signature_valid(raw, x_paystack_signature, settings.paystack_secret_key):
        return JSONResponse(status_code=401, content={"detail": "Invalid signature"})
    try:
        payload = json.loads(raw)
    except ValueError:
        return JSONResponse(status_code=422, content={"detail": "Invalid payload"})
    event = str(payload.get("event", ""))
    data = payload.get("data") or {}
    repo = get_repository(settings)
    event_key = webhook_event_key("paystack", event, data)
    first_delivery = repo.record_webhook(
        "paystack", event_key, hashlib.sha256(raw).hexdigest())
    if event != "charge.success" or data.get("status") != "success":
        return {"received": True, "ignored": True, "duplicate": not first_delivery}
    reference = str(data.get("reference", ""))
    payment = repo.get_payment_by_reference(reference)
    if not payment:
        return JSONResponse(status_code=404, content={"detail": "Payment not found"})
    if int(data.get("amount", -1)) != int(payment["amount_minor"]) or \
            str(data.get("currency", "")).upper() != str(payment["currency"]).upper():
        repo.audit(payment["user_id"], "payment.webhook_mismatch", "payment", payment["id"])
        return JSONResponse(status_code=422, content={"detail": "Amount or currency mismatch"})
    # Exactly-once grant: a duplicate delivery replays this safely.
    granted = repo.grant_credits(payment["user_id"], int(payment["credits"]),
                                 payment["id"], f"paystack:{reference}")
    if payment["status"] != "success":
        repo.update_payment(payment["id"], {"status": "success"})
    if granted:
        repo.audit(payment["user_id"], "payment.credits_granted", "payment", payment["id"],
                   {"credits": payment["credits"]})
    return {"received": True, "credits_granted": granted, "duplicate": not first_delivery}


# --- admin ----------------------------------------------------------------------
@app.get("/api/v1/admin/jobs")
def admin_jobs(request: Request):
    settings = Settings()
    user = current_user(request, settings)
    repo = get_repository(settings)
    profile = repo.get_profile(user.id)
    if not profile or profile.get("role") != "admin" or profile.get("status") != "active":
        return JSONResponse(status_code=403, content={
            "detail": "Admin access is required.", "code": "forbidden"})
    repo.audit(user.id, "admin.jobs_viewed", "job", None)
    return {"jobs": [public_job(j) | {"user_id": j["user_id"]} for j in repo.admin_list_jobs()],
            "mock": repo.is_mock}
