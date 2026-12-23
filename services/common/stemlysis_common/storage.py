"""Cloudflare R2 object storage (S3-compatible) via boto3.

When R2 is not configured every operation raises ConfigError, which
the API turns into a clear 503. A fake signed URL is never returned.
The mock store exists only behind STEMLYSIS_DEV_MOCK=1 and its URLs
are visibly mock:// URLs.
"""
from __future__ import annotations

import pathlib

from .config import Settings
from .errors import ConfigError


class R2Storage:
    is_mock = False

    def __init__(self, settings: Settings):
        if not settings.storage_configured:
            raise ConfigError("Object storage (Cloudflare R2)")
        try:
            import boto3
            from botocore.config import Config as BotoConfig
        except ImportError as exc:
            raise ConfigError("Object storage client (boto3)") from exc
        self.bucket = settings.r2_bucket
        self.ttl = settings.signed_url_ttl_seconds
        self.client = boto3.client(
            "s3", endpoint_url=settings.r2_endpoint,
            aws_access_key_id=settings.r2_access_key_id,
            aws_secret_access_key=settings.r2_secret_access_key,
            region_name="auto", config=BotoConfig(signature_version="s3v4"))

    def presign_put(self, key: str, content_type: str) -> str:
        return self.client.generate_presigned_url(
            "put_object", Params={"Bucket": self.bucket, "Key": key, "ContentType": content_type},
            ExpiresIn=self.ttl)

    def presign_get(self, key: str, download_name: str | None = None) -> str:
        params = {"Bucket": self.bucket, "Key": key}
        if download_name:
            params["ResponseContentDisposition"] = f'attachment; filename="{download_name}"'
        return self.client.generate_presigned_url("get_object", Params=params, ExpiresIn=self.ttl)

    def head(self, key: str) -> dict | None:
        try:
            resp = self.client.head_object(Bucket=self.bucket, Key=key)
            return {"size_bytes": resp["ContentLength"], "content_type": resp.get("ContentType")}
        except Exception:
            return None

    def get_head_bytes(self, key: str, count: int = 64) -> bytes:
        resp = self.client.get_object(Bucket=self.bucket, Key=key, Range=f"bytes=0-{count - 1}")
        return resp["Body"].read()

    def download_to(self, key: str, path: str) -> None:
        self.client.download_file(self.bucket, key, path)

    def upload_from(self, path: str, key: str, content_type: str = "audio/wav") -> int:
        self.client.upload_file(path, self.bucket, key, ExtraArgs={"ContentType": content_type})
        return pathlib.Path(path).stat().st_size

    def upload_bytes(self, data: bytes, key: str, content_type: str) -> int:
        self.client.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type)
        return len(data)

    def read_bytes(self, key: str) -> bytes:
        return self.client.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def delete(self, key: str) -> None:
        self.client.delete_object(Bucket=self.bucket, Key=key)


class MockStorage:
    """Dev mock only. URLs are mock:// so nobody mistakes them for real."""
    is_mock = True

    def presign_put(self, key: str, content_type: str) -> str:
        return f"mock://upload/{key}"

    def presign_get(self, key: str, download_name: str | None = None) -> str:
        return f"mock://download/{key}"

    def head(self, key: str):
        return None

    def get_head_bytes(self, key: str, count: int = 64) -> bytes:
        return b""

    def download_to(self, key: str, path: str) -> None:
        raise ConfigError("Object storage (mock has no real files)")

    def upload_from(self, path: str, key: str, content_type: str = "audio/wav") -> int:
        raise ConfigError("Object storage (mock cannot store files)")

    def upload_bytes(self, data: bytes, key: str, content_type: str) -> int:
        raise ConfigError("Object storage (mock cannot store files)")

    def read_bytes(self, key: str) -> bytes:
        raise ConfigError("Object storage (mock has no real files)")

    def delete(self, key: str) -> None:
        return None


def get_storage(settings: Settings):
    if settings.dev_mock and not settings.storage_configured:
        return MockStorage()
    return R2Storage(settings)
