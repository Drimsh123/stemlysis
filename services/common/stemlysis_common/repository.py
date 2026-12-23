"""Data access.

Production path: Supabase PostgREST with the service-role key (server
side only; row level security still protects direct client access).
Credit movements go through Postgres RPC functions defined in
supabase/migrations so reserve/debit/release/grant are atomic and
exactly-once by idempotency key.

Dev mock path: an in-memory store, used ONLY when
STEMLYSIS_DEV_MOCK=1. It is labelled as mock everywhere it surfaces
and must never be enabled in production.
"""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.parse
import urllib.request
import uuid
from datetime import datetime, timezone

from .config import Settings
from .errors import ConfigError, InsufficientCreditsError, NotFoundError


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def new_id() -> str:
    return str(uuid.uuid4())


class SupabaseRepository:
    is_mock = False

    def __init__(self, settings: Settings):
        if not settings.db_configured:
            raise ConfigError("Database (Supabase)")
        self.base = f"{settings.supabase_url}/rest/v1"
        self.key = settings.supabase_service_role_key

    def _request(self, method: str, path: str, body=None, params: dict | None = None):
        url = f"{self.base}/{path}"
        if params:
            url += "?" + urllib.parse.urlencode(params)
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={
            "apikey": self.key,
            "Authorization": f"Bearer {self.key}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        })
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                raw = resp.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode(errors="replace")[:500]
            if exc.code == 404:
                raise NotFoundError(detail) from exc
            if "insufficient_credits" in detail:
                raise InsufficientCreditsError("Not enough credits") from exc
            raise RuntimeError(f"Database request failed ({exc.code}): {detail}") from exc

    def _one(self, table: str, params: dict):
        rows = self._request("GET", table, params={**params, "limit": "1"})
        return rows[0] if rows else None

    def get_profile(self, user_id: str):
        return self._one("profiles", {"id": f"eq.{user_id}", "select": "*"})

    def create_job(self, job: dict) -> dict:
        rows = self._request("POST", "jobs", body=job)
        return rows[0]

    def get_job(self, job_id: str):
        return self._one("jobs", {"id": f"eq.{job_id}", "select": "*"})

    def find_job_by_idempotency(self, user_id: str, key: str):
        return self._one("jobs", {"user_id": f"eq.{user_id}", "idempotency_key": f"eq.{key}", "select": "*"})

    def list_jobs(self, user_id: str, limit: int = 50) -> list[dict]:
        return self._request("GET", "jobs", params={
            "user_id": f"eq.{user_id}", "select": "*", "order": "created_at.desc", "limit": str(limit)}) or []

    def admin_list_jobs(self, limit: int = 100) -> list[dict]:
        return self._request("GET", "jobs", params={
            "select": "*", "order": "created_at.desc", "limit": str(limit)}) or []

    def update_job(self, job_id: str, fields: dict) -> dict:
        rows = self._request("PATCH", "jobs", body={**fields, "updated_at": now_iso()},
                             params={"id": f"eq.{job_id}"})
        if not rows:
            raise NotFoundError("Job not found")
        return rows[0]

    def list_stems(self, job_id: str) -> list[dict]:
        return self._request("GET", "stems", params={
            "job_id": f"eq.{job_id}", "select": "*", "order": "stem_type.asc"}) or []

    def get_stem(self, stem_id: str):
        return self._one("stems", {"id": f"eq.{stem_id}", "select": "*"})

    def insert_stems(self, stems: list[dict]) -> list[dict]:
        if not stems:
            return []
        return self._request("POST", "stems", body=stems) or []

    def mark_stems_deleted(self, stem_ids: list[str]) -> None:
        for stem_id in stem_ids:
            self._request("PATCH", "stems", body={"deleted_at": now_iso()},
                          params={"id": f"eq.{stem_id}"})

    def expired_stems(self, before_iso: str) -> list[dict]:
        return self._request("GET", "stems", params={
            "select": "*", "expires_at": f"lt.{before_iso}", "deleted_at": "is.null", "limit": "500"}) or []

    def get_account(self, user_id: str):
        return self._one("credit_accounts", {"user_id": f"eq.{user_id}", "select": "*"})

    def _rpc_bool(self, fn: str, args: dict) -> bool:
        result = self._request("POST", f"rpc/{fn}", body=args)
        return bool(result)

    def reserve_credits(self, user_id, amount, job_id, idempotency_key) -> bool:
        return self._rpc_bool("reserve_credits", {
            "p_user_id": user_id, "p_amount": amount, "p_job_id": job_id,
            "p_idempotency_key": idempotency_key})

    def debit_reserved(self, user_id, amount, job_id, idempotency_key) -> bool:
        return self._rpc_bool("debit_reserved_credits", {
            "p_user_id": user_id, "p_amount": amount, "p_job_id": job_id,
            "p_idempotency_key": idempotency_key})

    def release_reserved(self, user_id, amount, job_id, idempotency_key) -> bool:
        return self._rpc_bool("release_reserved_credits", {
            "p_user_id": user_id, "p_amount": amount, "p_job_id": job_id,
            "p_idempotency_key": idempotency_key})

    def grant_credits(self, user_id, amount, payment_id, idempotency_key) -> bool:
        return self._rpc_bool("grant_credits", {
            "p_user_id": user_id, "p_amount": amount, "p_payment_id": payment_id,
            "p_idempotency_key": idempotency_key})

    def list_ledger(self, user_id: str, limit: int = 100) -> list[dict]:
        return self._request("GET", "credit_ledger", params={
            "user_id": f"eq.{user_id}", "select": "*", "order": "created_at.desc", "limit": str(limit)}) or []

    def create_payment(self, payment: dict) -> dict:
        return self._request("POST", "payments", body=payment)[0]

    def get_payment_by_reference(self, reference: str):
        return self._one("payments", {"provider_reference": f"eq.{reference}", "select": "*"})

    def update_payment(self, payment_id: str, fields: dict) -> dict:
        rows = self._request("PATCH", "payments", body={**fields, "updated_at": now_iso()},
                             params={"id": f"eq.{payment_id}"})
        if not rows:
            raise NotFoundError("Payment not found")
        return rows[0]

    def list_payments(self, user_id: str, limit: int = 50) -> list[dict]:
        return self._request("GET", "payments", params={
            "user_id": f"eq.{user_id}", "select": "*", "order": "created_at.desc", "limit": str(limit)}) or []

    def record_webhook(self, provider: str, event_key: str, payload_hash: str) -> bool:
        """True the first time, False for a duplicate delivery."""
        try:
            self._request("POST", "webhook_events", body={
                "provider": provider, "event_id": event_key, "payload_hash": payload_hash,
                "outcome": "received"})
            return True
        except RuntimeError as exc:
            if "duplicate" in str(exc).lower() or "23505" in str(exc):
                return False
            raise

    def audit(self, actor_id, action, resource_type, resource_id, metadata=None) -> None:
        try:
            self._request("POST", "audit_events", body={
                "actor_id": actor_id, "action": action, "resource_type": resource_type,
                "resource_id": resource_id, "metadata": metadata or {}})
        except Exception:
            pass  # audit must never break the user-facing operation


class InMemoryRepository:
    """Dev-mock only (STEMLYSIS_DEV_MOCK=1). Same semantics, no persistence."""
    is_mock = True

    def __init__(self):
        self.lock = threading.Lock()
        self.profiles = {"dev-mock-user": {"id": "dev-mock-user", "email": "mock@localhost",
                                           "display_name": "Dev mock user", "role": "admin", "status": "active"}}
        self.jobs: dict[str, dict] = {}
        self.stems: dict[str, dict] = {}
        self.accounts = {"dev-mock-user": {"user_id": "dev-mock-user", "available_balance": 1000,
                                           "reserved_balance": 0}}
        self.ledger: list[dict] = []
        self.ledger_keys: set[str] = set()
        self.payments: dict[str, dict] = {}
        self.webhooks: set[tuple[str, str]] = set()
        self.audit_events: list[dict] = []

    def get_profile(self, user_id):
        return self.profiles.get(user_id)

    def create_job(self, job):
        job = {**job, "created_at": now_iso(), "updated_at": now_iso()}
        self.jobs[job["id"]] = job
        return dict(job)

    def get_job(self, job_id):
        job = self.jobs.get(job_id)
        return dict(job) if job else None

    def find_job_by_idempotency(self, user_id, key):
        for job in self.jobs.values():
            if job["user_id"] == user_id and job.get("idempotency_key") == key:
                return dict(job)
        return None

    def list_jobs(self, user_id, limit=50):
        rows = [dict(j) for j in self.jobs.values() if j["user_id"] == user_id]
        return sorted(rows, key=lambda j: j["created_at"], reverse=True)[:limit]

    def admin_list_jobs(self, limit=100):
        return sorted((dict(j) for j in self.jobs.values()),
                      key=lambda j: j["created_at"], reverse=True)[:limit]

    def update_job(self, job_id, fields):
        if job_id not in self.jobs:
            raise NotFoundError("Job not found")
        self.jobs[job_id].update(fields, updated_at=now_iso())
        return dict(self.jobs[job_id])

    def list_stems(self, job_id):
        return [dict(s) for s in self.stems.values() if s["job_id"] == job_id]

    def get_stem(self, stem_id):
        stem = self.stems.get(stem_id)
        return dict(stem) if stem else None

    def insert_stems(self, stems):
        out = []
        for stem in stems:
            row = {**stem, "created_at": now_iso(), "deleted_at": stem.get("deleted_at")}
            self.stems[row["id"]] = row
            out.append(dict(row))
        return out

    def mark_stems_deleted(self, stem_ids):
        for stem_id in stem_ids:
            if stem_id in self.stems:
                self.stems[stem_id]["deleted_at"] = now_iso()

    def expired_stems(self, before_iso):
        return [dict(s) for s in self.stems.values()
                if s.get("expires_at") and s["expires_at"] < before_iso and not s.get("deleted_at")]

    def get_account(self, user_id):
        account = self.accounts.get(user_id)
        return dict(account) if account else None

    def _ledger_once(self, key, entry) -> bool:
        if key in self.ledger_keys:
            return False
        self.ledger_keys.add(key)
        self.ledger.append({**entry, "id": new_id(), "created_at": now_iso(),
                            "idempotency_key": key})
        return True

    def _account(self, user_id):
        return self.accounts.setdefault(
            user_id, {"user_id": user_id, "available_balance": 0, "reserved_balance": 0})

    def reserve_credits(self, user_id, amount, job_id, idempotency_key):
        with self.lock:
            if idempotency_key in self.ledger_keys:
                return False
            account = self._account(user_id)
            if account["available_balance"] < amount:
                raise InsufficientCreditsError("Not enough credits")
            account["available_balance"] -= amount
            account["reserved_balance"] += amount
            return self._ledger_once(idempotency_key, {
                "user_id": user_id, "job_id": job_id, "payment_id": None,
                "entry_type": "reserve", "amount": amount})

    def debit_reserved(self, user_id, amount, job_id, idempotency_key):
        with self.lock:
            if idempotency_key in self.ledger_keys:
                return False
            account = self._account(user_id)
            account["reserved_balance"] = max(0, account["reserved_balance"] - amount)
            return self._ledger_once(idempotency_key, {
                "user_id": user_id, "job_id": job_id, "payment_id": None,
                "entry_type": "debit", "amount": amount})

    def release_reserved(self, user_id, amount, job_id, idempotency_key):
        with self.lock:
            if idempotency_key in self.ledger_keys:
                return False
            account = self._account(user_id)
            moved = min(amount, account["reserved_balance"])
            account["reserved_balance"] -= moved
            account["available_balance"] += moved
            return self._ledger_once(idempotency_key, {
                "user_id": user_id, "job_id": job_id, "payment_id": None,
                "entry_type": "release", "amount": amount})

    def grant_credits(self, user_id, amount, payment_id, idempotency_key):
        with self.lock:
            if idempotency_key in self.ledger_keys:
                return False
            self._account(user_id)["available_balance"] += amount
            return self._ledger_once(idempotency_key, {
                "user_id": user_id, "job_id": None, "payment_id": payment_id,
                "entry_type": "grant", "amount": amount})

    def list_ledger(self, user_id, limit=100):
        return [dict(e) for e in reversed(self.ledger) if e["user_id"] == user_id][:limit]

    def create_payment(self, payment):
        row = {**payment, "created_at": now_iso(), "updated_at": now_iso()}
        self.payments[row["id"]] = row
        return dict(row)

    def get_payment_by_reference(self, reference):
        for payment in self.payments.values():
            if payment["provider_reference"] == reference:
                return dict(payment)
        return None

    def update_payment(self, payment_id, fields):
        if payment_id not in self.payments:
            raise NotFoundError("Payment not found")
        self.payments[payment_id].update(fields, updated_at=now_iso())
        return dict(self.payments[payment_id])

    def list_payments(self, user_id, limit=50):
        rows = [dict(p) for p in self.payments.values() if p["user_id"] == user_id]
        return sorted(rows, key=lambda p: p["created_at"], reverse=True)[:limit]

    def record_webhook(self, provider, event_key, payload_hash):
        key = (provider, event_key)
        if key in self.webhooks:
            return False
        self.webhooks.add(key)
        return True

    def audit(self, actor_id, action, resource_type, resource_id, metadata=None):
        self.audit_events.append({"actor_id": actor_id, "action": action,
                                  "resource_type": resource_type, "resource_id": resource_id,
                                  "metadata": metadata or {}, "created_at": now_iso()})


_mock_singleton: InMemoryRepository | None = None


def get_repository(settings: Settings):
    global _mock_singleton
    if settings.dev_mock:
        if _mock_singleton is None:
            _mock_singleton = InMemoryRepository()
        return _mock_singleton
    return SupabaseRepository(settings)  # raises ConfigError when unset
