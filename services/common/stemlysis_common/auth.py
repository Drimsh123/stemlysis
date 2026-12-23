"""Server-side Supabase JWT verification.

Order: dev-mock token (only when STEMLYSIS_DEV_MOCK=1), HS256 with the
project JWT secret, asymmetric keys via JWKS (PyJWT), then Supabase's
/auth/v1/user endpoint as a verification fallback. A token is never
trusted from its claims alone without a signature/endpoint check.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
import urllib.request
from dataclasses import dataclass

from .config import Settings
from .errors import ConfigError


@dataclass(frozen=True)
class AuthUser:
    id: str
    email: str | None
    is_mock: bool = False


class AuthError(RuntimeError):
    pass


def _b64url_decode(segment: str) -> bytes:
    return base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))


def verify_hs256(token: str, secret: str) -> dict:
    parts = token.split(".")
    if len(parts) != 3:
        raise AuthError("Invalid token")
    header = json.loads(_b64url_decode(parts[0]))
    if header.get("alg") != "HS256":
        raise AuthError("Unexpected token algorithm")
    signing_input = f"{parts[0]}.{parts[1]}".encode()
    expected = hmac.new(secret.encode(), signing_input, hashlib.sha256).digest()
    if not hmac.compare_digest(expected, _b64url_decode(parts[2])):
        raise AuthError("Invalid token signature")
    claims = json.loads(_b64url_decode(parts[1]))
    if claims.get("exp", 0) < time.time():
        raise AuthError("Token has expired")
    if not claims.get("sub"):
        raise AuthError("Token has no subject")
    return claims


def verify_token(token: str, settings: Settings) -> AuthUser:
    if settings.dev_mock:
        if token == "dev-mock":
            return AuthUser(id="dev-mock-user", email="mock@localhost", is_mock=True)
        if not settings.auth_configured:
            raise AuthError("Invalid token")
    if not settings.auth_configured:
        raise ConfigError("Auth (Supabase)")
    if settings.supabase_jwt_secret:
        claims = verify_hs256(token, settings.supabase_jwt_secret)
        return AuthUser(id=str(claims["sub"]), email=claims.get("email"))
    if settings.supabase_jwks_url:
        try:
            import jwt  # PyJWT, in services/api/requirements.txt
            from jwt import PyJWKClient
        except ImportError as exc:
            raise ConfigError("Auth JWKS support (PyJWT)") from exc
        try:
            key = PyJWKClient(settings.supabase_jwks_url).get_signing_key_from_jwt(token)
            claims = jwt.decode(token, key.key, algorithms=["RS256", "ES256"],
                                options={"verify_aud": False})
        except Exception as exc:
            raise AuthError("Invalid token") from exc
        return AuthUser(id=str(claims["sub"]), email=claims.get("email"))
    # Fallback: ask Supabase to verify the token.
    req = urllib.request.Request(
        f"{settings.supabase_url}/auth/v1/user",
        headers={"apikey": settings.supabase_service_role_key,
                 "Authorization": f"Bearer {token}"})
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            user = json.loads(resp.read())
    except Exception as exc:
        raise AuthError("Invalid token") from exc
    if not user.get("id"):
        raise AuthError("Invalid token")
    return AuthUser(id=str(user["id"]), email=user.get("email"))
