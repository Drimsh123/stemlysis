"""Pure Stemlysis domain logic.

No I/O, no third-party imports: this module is unit-tested with the
standard library only and is shared by the API and the worker so the
two services can never disagree about modes, states or credits.

Credit rates are configuration, not prices. The defaults below are a
provisional internal unit (credits per started minute) so the ledger
can be exercised end to end; they publish no money price and must be
re-set from measured cost per processed minute before paid launch
(spec: "Project decisions to keep explicit").
"""
from __future__ import annotations

import hashlib
import hmac
import math
from dataclasses import dataclass

MODES: dict[str, tuple[str, ...]] = {
    "two-stem": ("vocals", "instrumental"),
    "four-stem": ("vocals", "drums", "bass", "other"),
}

JOB_STATES = ("uploaded", "queued", "processing", "completed", "failed", "cancelled")

_TRANSITIONS: dict[str, frozenset[str]] = {
    "uploaded": frozenset({"queued", "failed", "cancelled"}),
    "queued": frozenset({"processing", "failed", "cancelled"}),
    "processing": frozenset({"completed", "failed"}),
    "completed": frozenset(),
    "failed": frozenset(),
    "cancelled": frozenset(),
}


def stems_for_mode(mode: str) -> tuple[str, ...]:
    try:
        return MODES[mode]
    except KeyError:
        raise ValueError(f"Unsupported separation mode: {mode!r}") from None


def can_transition(current: str, target: str) -> bool:
    return target in _TRANSITIONS.get(current, frozenset())


def assert_transition(current: str, target: str) -> None:
    if current not in _TRANSITIONS:
        raise ValueError(f"Unknown job state: {current!r}")
    if not can_transition(current, target):
        raise ValueError(f"Job cannot move from {current} to {target}")


@dataclass(frozen=True)
class CreditRates:
    two_stem_per_minute: int = 10
    four_stem_per_minute: int = 16

    def rate_for(self, mode: str) -> int:
        stems_for_mode(mode)  # validates mode
        return self.two_stem_per_minute if mode == "two-stem" else self.four_stem_per_minute


def credit_cost(duration_seconds: float, mode: str, rates: CreditRates = CreditRates()) -> int:
    """Credits for a job: rate x started minutes, minimum one minute."""
    if not math.isfinite(duration_seconds) or duration_seconds <= 0:
        raise ValueError("Duration must be a positive number of seconds")
    minutes = max(1, math.ceil(duration_seconds / 60))
    return minutes * rates.rate_for(mode)


# --- File validation (FR-005/FR-006) -------------------------------------

SUPPORTED_FORMATS: dict[str, dict[str, tuple[str, ...]]] = {
    "mp3": {"extensions": ("mp3",), "mime_types": ("audio/mpeg", "audio/mp3")},
    "wav": {"extensions": ("wav",), "mime_types": ("audio/wav", "audio/x-wav", "audio/wave")},
    "flac": {"extensions": ("flac",), "mime_types": ("audio/flac", "audio/x-flac")},
    "m4a": {"extensions": ("m4a", "aac"), "mime_types": ("audio/mp4", "audio/aac", "audio/x-m4a")},
    "ogg": {"extensions": ("ogg",), "mime_types": ("audio/ogg",)},
}


@dataclass(frozen=True)
class UploadLimits:
    # Provisional safety caps, configurable by env. The spec leaves the
    # final limits to model/storage benchmarking; these only stop abuse
    # and accidental huge uploads before that decision is made.
    max_file_bytes: int = 200 * 1024 * 1024
    max_duration_seconds: float = 20 * 60


@dataclass(frozen=True)
class FileCheck:
    ok: bool
    format: str | None
    error_code: str | None
    message: str | None


def format_for_name(file_name: str) -> str | None:
    ext = file_name.rsplit(".", 1)[-1].lower() if "." in file_name else ""
    for fmt, spec in SUPPORTED_FORMATS.items():
        if ext in spec["extensions"]:
            return fmt
    return None


def validate_upload_metadata(
    file_name: str,
    content_type: str | None,
    size_bytes: int,
    duration_seconds: float | None,
    limits: UploadLimits = UploadLimits(),
) -> FileCheck:
    fmt = format_for_name(file_name)
    if fmt is None:
        return FileCheck(False, None, "unsupported_format",
                         "Supported formats: MP3, WAV, FLAC, M4A/AAC and OGG.")
    if content_type:
        allowed = {m for spec in SUPPORTED_FORMATS.values() for m in spec["mime_types"]}
        # Browsers sometimes send application/octet-stream; the byte
        # sniff in the API / ffprobe in the worker is authoritative.
        if content_type.lower() not in allowed and content_type.lower() != "application/octet-stream":
            return FileCheck(False, fmt, "unsupported_format",
                             "That file type is not a supported audio format.")
    if size_bytes <= 0:
        return FileCheck(False, fmt, "empty_file", "That file is empty.")
    if size_bytes > limits.max_file_bytes:
        return FileCheck(False, fmt, "file_too_large",
                         f"Files must be {limits.max_file_bytes // (1024 * 1024)} MB or smaller.")
    if duration_seconds is not None:
        if not math.isfinite(duration_seconds) or duration_seconds <= 0:
            return FileCheck(False, fmt, "invalid_duration",
                             "The track duration could not be read.")
        if duration_seconds > limits.max_duration_seconds:
            return FileCheck(False, fmt, "duration_too_long",
                             f"Tracks must be {int(limits.max_duration_seconds // 60)} minutes or shorter.")
    return FileCheck(True, fmt, None, None)


def sniff_audio_format(head: bytes) -> str | None:
    """Identify a format from its first bytes; None if unrecognised."""
    if head.startswith(b"ID3") or (len(head) > 1 and head[0] == 0xFF and head[1] & 0xE0 == 0xE0):
        return "mp3"
    if head.startswith(b"RIFF") and head[8:12] == b"WAVE":
        return "wav"
    if head.startswith(b"fLaC"):
        return "flac"
    if head.startswith(b"OggS"):
        return "ogg"
    if head[4:8] == b"ftyp":
        return "m4a"
    if len(head) > 1 and head[0] == 0xFF and head[1] & 0xF6 == 0xF0:
        return "m4a"  # AAC ADTS
    return None


# --- Paystack --------------------------------------------------------------

def paystack_signature_valid(raw_body: bytes, signature: str | None, secret: str) -> bool:
    if not signature or not secret:
        return False
    expected = hmac.new(secret.encode(), raw_body, hashlib.sha512).hexdigest()
    return hmac.compare_digest(expected, signature.strip().lower())


def webhook_event_key(provider: str, event_type: str, data: dict) -> str:
    """Stable idempotency key for a provider webhook delivery."""
    ident = data.get("id") or data.get("reference") or ""
    return f"{provider}:{event_type}:{ident}"
