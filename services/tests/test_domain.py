"""Pure-logic tests: stdlib only, no external services or keys.

Run: PYTHONPATH=services/common:services/api:services/worker \
  python3 -m unittest discover -s services/tests -v
"""
import hashlib
import hmac
import json
import unittest

from stemlysis_common.domain import (
    CreditRates,
    UploadLimits,
    assert_transition,
    can_transition,
    credit_cost,
    paystack_signature_valid,
    sniff_audio_format,
    stems_for_mode,
    validate_upload_metadata,
    webhook_event_key,
)
from stemlysis_common.repository import InMemoryRepository
from stemlysis_common.errors import InsufficientCreditsError


class ModeMappingTests(unittest.TestCase):
    def test_two_stem(self):
        self.assertEqual(stems_for_mode("two-stem"), ("vocals", "instrumental"))

    def test_four_stem(self):
        self.assertEqual(stems_for_mode("four-stem"), ("vocals", "drums", "bass", "other"))

    def test_unknown_mode_rejected(self):
        with self.assertRaises(ValueError):
            stems_for_mode("six-stem")


class CreditTests(unittest.TestCase):
    def test_started_minutes(self):
        self.assertEqual(credit_cost(1, "two-stem"), 10)
        self.assertEqual(credit_cost(60, "two-stem"), 10)
        self.assertEqual(credit_cost(61, "two-stem"), 20)
        self.assertEqual(credit_cost(61, "four-stem"), 32)
        self.assertEqual(credit_cost(180, "four-stem"), 48)

    def test_custom_rates(self):
        rates = CreditRates(two_stem_per_minute=3, four_stem_per_minute=5)
        self.assertEqual(credit_cost(120, "four-stem", rates), 10)

    def test_invalid_duration(self):
        for bad in (0, -5, float("nan"), float("inf")):
            with self.assertRaises(ValueError):
                credit_cost(bad, "two-stem")


class JobStateTests(unittest.TestCase):
    def test_happy_path(self):
        for a, b in [("uploaded", "queued"), ("queued", "processing"),
                     ("processing", "completed"), ("queued", "cancelled"),
                     ("processing", "failed")]:
            self.assertTrue(can_transition(a, b), (a, b))
            assert_transition(a, b)

    def test_terminal_states_are_final(self):
        for terminal in ("completed", "failed", "cancelled"):
            for target in ("uploaded", "queued", "processing", "completed"):
                self.assertFalse(can_transition(terminal, target), (terminal, target))

    def test_skipping_processing_rejected(self):
        with self.assertRaises(ValueError):
            assert_transition("uploaded", "completed")
        with self.assertRaises(ValueError):
            assert_transition("queued", "completed")


class FileValidationTests(unittest.TestCase):
    limits = UploadLimits(max_file_bytes=1000, max_duration_seconds=120)

    def test_supported_formats(self):
        for name, mime in [("a.mp3", "audio/mpeg"), ("a.wav", "audio/wav"),
                           ("a.flac", "audio/flac"), ("a.m4a", "audio/mp4"),
                           ("a.ogg", "audio/ogg")]:
            check = validate_upload_metadata(name, mime, 500, 60, self.limits)
            self.assertTrue(check.ok, name)

    def test_rejections(self):
        cases = [
            ("a.txt", "text/plain", 500, 60, "unsupported_format"),
            ("a.mp3", "audio/mpeg", 0, 60, "empty_file"),
            ("a.mp3", "audio/mpeg", 1001, 60, "file_too_large"),
            ("a.mp3", "audio/mpeg", 500, 121, "duration_too_long"),
            ("a.mp3", "audio/mpeg", 500, 0, "invalid_duration"),
        ]
        for name, mime, size, duration, code in cases:
            check = validate_upload_metadata(name, mime, size, duration, self.limits)
            self.assertFalse(check.ok, name)
            self.assertEqual(check.error_code, code)

    def test_sniffing(self):
        self.assertEqual(sniff_audio_format(b"ID3\x04\x00rest"), "mp3")
        self.assertEqual(sniff_audio_format(b"RIFF\x24\x00\x00\x00WAVEfmt"), "wav")
        self.assertEqual(sniff_audio_format(b"fLaC\x00\x00"), "flac")
        self.assertEqual(sniff_audio_format(b"OggS\x00\x02"), "ogg")
        self.assertEqual(sniff_audio_format(b"\x00\x00\x00\x18ftypM4A "), "m4a")
        self.assertIsNone(sniff_audio_format(b"not audio at all"))
        self.assertIsNone(sniff_audio_format(b""))


class PaystackTests(unittest.TestCase):
    secret = "sk_test_example_only"

    def sign(self, body: bytes) -> str:
        return hmac.new(self.secret.encode(), body, hashlib.sha512).hexdigest()

    def test_valid_signature(self):
        body = json.dumps({"event": "charge.success"}).encode()
        self.assertTrue(paystack_signature_valid(body, self.sign(body), self.secret))

    def test_invalid_signature(self):
        body = b"{}"
        self.assertFalse(paystack_signature_valid(body, "0" * 128, self.secret))
        self.assertFalse(paystack_signature_valid(body, None, self.secret))
        self.assertFalse(paystack_signature_valid(body, self.sign(body), ""))
        self.assertFalse(paystack_signature_valid(b'{"tampered":1}', self.sign(body), self.secret))

    def test_webhook_event_key_stable(self):
        data = {"id": 123, "reference": "ref-1"}
        self.assertEqual(webhook_event_key("paystack", "charge.success", data),
                         "paystack:charge.success:123")
        self.assertEqual(webhook_event_key("paystack", "charge.success", {"reference": "r"}),
                         "paystack:charge.success:r")


class CreditLedgerTests(unittest.TestCase):
    def setUp(self):
        self.repo = InMemoryRepository()
        self.user = "dev-mock-user"  # starts with 1000 mock credits

    def balance(self):
        account = self.repo.get_account(self.user)
        return account["available_balance"], account["reserved_balance"]

    def test_reserve_debit_exactly_once(self):
        self.assertTrue(self.repo.reserve_credits(self.user, 32, "job-1", "reserve:job-1"))
        self.assertEqual(self.balance(), (968, 32))
        # Replay with the same idempotency key does nothing.
        self.assertFalse(self.repo.reserve_credits(self.user, 32, "job-1", "reserve:job-1"))
        self.assertEqual(self.balance(), (968, 32))
        self.assertTrue(self.repo.debit_reserved(self.user, 32, "job-1", "debit:job-1"))
        self.assertEqual(self.balance(), (968, 0))
        self.assertFalse(self.repo.debit_reserved(self.user, 32, "job-1", "debit:job-1"))
        self.assertEqual(self.balance(), (968, 0))

    def test_release_returns_reserved_exactly_once(self):
        self.repo.reserve_credits(self.user, 20, "job-2", "reserve:job-2")
        self.assertTrue(self.repo.release_reserved(self.user, 20, "job-2", "release:job-2"))
        self.assertEqual(self.balance(), (1000, 0))
        self.assertFalse(self.repo.release_reserved(self.user, 20, "job-2", "release:job-2"))
        self.assertEqual(self.balance(), (1000, 0))

    def test_insufficient_credits(self):
        with self.assertRaises(InsufficientCreditsError):
            self.repo.reserve_credits(self.user, 1001, "job-3", "reserve:job-3")
        self.assertEqual(self.balance(), (1000, 0))

    def test_grant_exactly_once_for_duplicate_webhook(self):
        self.assertTrue(self.repo.grant_credits(self.user, 100, "pay-1", "paystack:ref-1"))
        self.assertFalse(self.repo.grant_credits(self.user, 100, "pay-1", "paystack:ref-1"))
        self.assertEqual(self.balance(), (1100, 0))
        self.assertTrue(self.repo.record_webhook("paystack", "paystack:charge.success:1", "hash"))
        self.assertFalse(self.repo.record_webhook("paystack", "paystack:charge.success:1", "hash"))


if __name__ == "__main__":
    unittest.main()
