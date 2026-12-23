"""Environment configuration. Missing values mean "not configured",
never a silently invented default secret or URL."""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field

from .domain import CreditRates, UploadLimits


def _int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    return int(raw) if raw else default


@dataclass(frozen=True)
class CreditPack:
    id: str
    credits: int
    amount_minor: int
    currency: str


@dataclass(frozen=True)
class Settings:
    dev_mock: bool = field(default_factory=lambda: os.getenv("STEMLYSIS_DEV_MOCK") == "1")
    supabase_url: str = field(default_factory=lambda: os.getenv("SUPABASE_URL", "").rstrip("/"))
    supabase_service_role_key: str = field(default_factory=lambda: os.getenv("SUPABASE_SERVICE_ROLE_KEY", ""))
    supabase_jwt_secret: str = field(default_factory=lambda: os.getenv("SUPABASE_JWT_SECRET", ""))
    supabase_jwks_url: str = field(default_factory=lambda: os.getenv("SUPABASE_JWKS_URL", ""))
    r2_endpoint: str = field(default_factory=lambda: os.getenv("R2_ENDPOINT", ""))
    r2_bucket: str = field(default_factory=lambda: os.getenv("R2_BUCKET", ""))
    r2_access_key_id: str = field(default_factory=lambda: os.getenv("R2_ACCESS_KEY_ID", ""))
    r2_secret_access_key: str = field(default_factory=lambda: os.getenv("R2_SECRET_ACCESS_KEY", ""))
    redis_url: str = field(default_factory=lambda: os.getenv("REDIS_URL", ""))
    paystack_secret_key: str = field(default_factory=lambda: os.getenv("PAYSTACK_SECRET_KEY", ""))
    paystack_callback_url: str = field(default_factory=lambda: os.getenv("PAYSTACK_CALLBACK_URL", ""))
    sentry_dsn: str = field(default_factory=lambda: os.getenv("SENTRY_DSN", ""))
    demucs_model: str = field(default_factory=lambda: os.getenv("DEMUCS_MODEL", "htdemucs"))
    retention_days: int = field(default_factory=lambda: _int("STEMLYSIS_RETENTION_DAYS", 30))
    signed_url_ttl_seconds: int = field(default_factory=lambda: _int("STEMLYSIS_SIGNED_URL_TTL_SECONDS", 900))
    rate_limit_per_minute: int = field(default_factory=lambda: _int("STEMLYSIS_RATE_LIMIT_PER_MINUTE", 60))
    cors_origins: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            o.strip() for o in os.getenv("STEMLYSIS_CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()
        )
    )
    limits: UploadLimits = field(
        default_factory=lambda: UploadLimits(
            max_file_bytes=_int("STEMLYSIS_MAX_FILE_BYTES", UploadLimits.max_file_bytes),
            max_duration_seconds=_int("STEMLYSIS_MAX_DURATION_SECONDS", int(UploadLimits.max_duration_seconds)),
        )
    )
    credit_rates: CreditRates = field(
        default_factory=lambda: CreditRates(
            two_stem_per_minute=_int("STEMLYSIS_CREDITS_PER_MINUTE_TWO_STEM", 10),
            four_stem_per_minute=_int("STEMLYSIS_CREDITS_PER_MINUTE_FOUR_STEM", 16),
        )
    )

    @property
    def db_configured(self) -> bool:
        return bool(self.supabase_url and self.supabase_service_role_key)

    @property
    def auth_configured(self) -> bool:
        return bool(self.supabase_jwt_secret or self.supabase_jwks_url or (self.supabase_url and self.supabase_service_role_key))

    @property
    def storage_configured(self) -> bool:
        return bool(self.r2_endpoint and self.r2_bucket and self.r2_access_key_id and self.r2_secret_access_key)

    @property
    def queue_configured(self) -> bool:
        return bool(self.redis_url)

    @property
    def payments_configured(self) -> bool:
        return bool(self.paystack_secret_key and self.credit_packs())

    def credit_packs(self) -> list[CreditPack]:
        """Config-driven packs. No pack (and no price) exists by default."""
        raw = os.getenv("STEMLYSIS_CREDIT_PACKS_JSON", "").strip()
        if not raw:
            return []
        try:
            items = json.loads(raw)
            return [
                CreditPack(
                    id=str(i["id"]), credits=int(i["credits"]),
                    amount_minor=int(i["amount_minor"]), currency=str(i["currency"]).upper(),
                )
                for i in items
            ]
        except (ValueError, KeyError, TypeError):
            return []

    def readiness(self) -> dict[str, bool]:
        return {
            "database": self.db_configured,
            "auth": self.auth_configured,
            "storage": self.storage_configured,
            "queue": self.queue_configured,
            "payments": self.payments_configured,
            "dev_mock": self.dev_mock,
        }
