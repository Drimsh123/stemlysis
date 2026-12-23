"""API + worker behaviour under the explicit dev mock.

Skipped when FastAPI/httpx are not installed, so the pure-logic suite
still runs anywhere. The mock is labelled mock in every response and
no real file, stem or payment is produced here.
"""
import hashlib
import hmac
import json
import os
import unittest

os.environ["STEMLYSIS_DEV_MOCK"] = "1"

try:
    from fastapi.testclient import TestClient
    from app.main import app
    HAS_API = True
except Exception:  # ImportError or missing httpx for TestClient
    HAS_API = False

AUTH = {"Authorization": "Bearer dev-mock"}


@unittest.skipUnless(HAS_API, "FastAPI/TestClient not installed locally")
class ApiMockTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def test_health_and_readiness_are_honest(self):
        self.assertEqual(self.client.get("/health").status_code, 200)
        ready = self.client.get("/ready").json()
        self.assertEqual(ready["status"], "not_configured")
        self.assertTrue(ready["configured"]["dev_mock"])
        self.assertFalse(ready["configured"]["database"])

    def test_auth_required(self):
        self.assertEqual(self.client.get("/api/v1/jobs").status_code, 401)
        self.assertEqual(
            self.client.get("/api/v1/jobs", headers={"Authorization": "Bearer wrong"}).status_code,
            401)

    def test_job_lifecycle_reserve_duplicate_cancel_release(self):
        credits = self.client.get("/api/v1/credits", headers=AUTH).json()
        self.assertTrue(credits["mock"])
        start = credits["available_balance"]

        presign = self.client.post("/api/v1/uploads/presign", headers=AUTH, json={
            "file_name": "song.mp3", "content_type": "audio/mpeg",
            "size_bytes": 12345, "duration_seconds": 61})
        self.assertEqual(presign.status_code, 200, presign.text)
        self.assertTrue(presign.json()["upload_url"].startswith("mock://"))

        payload = {
            "source_key": presign.json()["source_key"],
            "original_filename": "song.mp3", "duration_seconds": 61,
            "mode": "four-stem", "idempotency_key": "test-job-key-0001"}
        created = self.client.post("/api/v1/jobs", headers=AUTH, json=payload)
        self.assertEqual(created.status_code, 200, created.text)
        job = created.json()["job"]
        self.assertEqual(job["status"], "queued")
        self.assertEqual(created.json()["credit_cost"], 32)
        self.assertIn("mock", created.json()["warning"].lower())

        duplicate = self.client.post("/api/v1/jobs", headers=AUTH, json=payload)
        self.assertTrue(duplicate.json()["duplicate"])
        self.assertEqual(duplicate.json()["job"]["id"], job["id"])

        after = self.client.get("/api/v1/credits", headers=AUTH).json()
        self.assertEqual(after["available_balance"], start - 32)
        self.assertEqual(after["reserved_balance"], 32)

        cancelled = self.client.post(f"/api/v1/jobs/{job['id']}/cancel", headers=AUTH, json={})
        self.assertEqual(cancelled.json()["job"]["status"], "cancelled")
        final = self.client.get("/api/v1/credits", headers=AUTH).json()
        self.assertEqual(final["available_balance"], start)
        self.assertEqual(final["reserved_balance"], 0)

    def test_payments_not_live_without_config(self):
        packs = self.client.get("/api/v1/payments/packs", headers=AUTH).json()
        self.assertFalse(packs["live"])
        self.assertEqual(packs["packs"], [])
        init = self.client.post("/api/v1/payments/initialize", headers=AUTH,
                                json={"pack_id": "starter"})
        self.assertEqual(init.status_code, 503)

    def test_webhook_signature_and_duplicate_grant(self):
        from stemlysis_common.config import Settings
        from stemlysis_common.repository import get_repository, new_id

        os.environ["PAYSTACK_SECRET_KEY"] = "sk_test_example_only"
        try:
            repo = get_repository(Settings())
            reference = f"stemlysis-test-{new_id()}"
            payment = repo.create_payment({
                "id": new_id(), "user_id": "dev-mock-user", "provider": "paystack",
                "provider_reference": reference, "pack_id": "test", "credits": 50,
                "amount_minor": 10000, "currency": "NGN", "status": "pending",
                "metadata": {}})
            body = json.dumps({"event": "charge.success", "data": {
                "id": 987654, "reference": reference, "status": "success",
                "amount": 10000, "currency": "NGN"}}).encode()
            signature = hmac.new(b"sk_test_example_only", body, hashlib.sha512).hexdigest()
            before = self.client.get("/api/v1/credits", headers=AUTH).json()["available_balance"]

            bad = self.client.post("/api/v1/payments/webhook", content=body,
                                   headers={"x-paystack-signature": "0" * 128})
            self.assertEqual(bad.status_code, 401)

            first = self.client.post("/api/v1/payments/webhook", content=body,
                                     headers={"x-paystack-signature": signature})
            self.assertEqual(first.status_code, 200, first.text)
            self.assertTrue(first.json()["credits_granted"])

            second = self.client.post("/api/v1/payments/webhook", content=body,
                                      headers={"x-paystack-signature": signature})
            self.assertEqual(second.status_code, 200, second.text)
            self.assertFalse(second.json()["credits_granted"])
            self.assertTrue(second.json()["duplicate"])

            after = self.client.get("/api/v1/credits", headers=AUTH).json()["available_balance"]
            self.assertEqual(after, before + 50)  # granted once, not twice
            self.assertEqual(repo.get_payment_by_reference(reference)["status"], "success")
            self.assertEqual(payment["credits"], 50)
        finally:
            os.environ.pop("PAYSTACK_SECRET_KEY", None)

    def test_worker_fails_honestly_without_real_storage(self):
        from stemlysis_common.config import Settings
        from stemlysis_common.repository import get_repository, new_id
        from worker.tasks import process_job

        repo = get_repository(Settings())
        job = repo.create_job({
            "id": new_id(), "user_id": "dev-mock-user",
            "source_key": "uploads/dev-mock-user/x/song.mp3",
            "original_filename": "song.mp3", "duration_seconds": 60,
            "mode": "two-stem", "model_id": "htdemucs", "status": "queued",
            "idempotency_key": f"worker-test-{new_id()}", "reserved_credits": 10,
            "error_code": None, "error_message": None, "expires_at": None,
            "completed_at": None})
        repo.reserve_credits("dev-mock-user", 10, job["id"], f"reserve:{job['id']}")
        before = repo.get_account("dev-mock-user")["available_balance"]
        result = process_job(job["id"], settings=Settings(), repo=repo)
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error_code"], "not_configured")
        self.assertEqual(repo.list_stems(job["id"]), [])  # no fake stems
        after = repo.get_account("dev-mock-user")
        self.assertEqual(after["available_balance"], before + 10)  # credits returned


if __name__ == "__main__":
    unittest.main()
