import base64
import hashlib
import hmac
import secrets
import time
from typing import Any

from fastapi import HTTPException, Request, Response
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

from app.config import settings
from app.db import get_conn

SESSION_COOKIE_NAME = "tailor_session"
CHALLENGE_COOKIE_NAME = "tailor_webauthn_challenge"
SLIDING_TIMEOUT_SECONDS = 14 * 24 * 3600
REAUTH_WINDOW_SECONDS = 300
CHALLENGE_TTL_SECONDS = 300

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_cached_epoch: int | None = None


def _session_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.session_secret, salt="tailor-operator-session")


def _challenge_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.session_secret, salt="tailor-webauthn-challenge")


def b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(text: str) -> bytes:
    padding = "=" * (-len(text) % 4)
    return base64.urlsafe_b64decode(text + padding)


def normalize_recovery_code(code: str) -> str:
    return "".join(ch for ch in code.strip().upper() if ch.isalnum())


def hash_recovery_code(code: str) -> str:
    normalized = normalize_recovery_code(code)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def generate_recovery_codes(count: int = 8) -> list[str]:
    codes: list[str] = []
    for _ in range(count):
        raw = "".join(secrets.choice(_ALPHABET) for _ in range(8))
        codes.append(f"{raw[:4]}-{raw[4:]}")
    return codes


def get_session_epoch(conn: Any | None = None, force_refresh: bool = False) -> int:
    global _cached_epoch
    if _cached_epoch is not None and not force_refresh:
        return _cached_epoch

    def _read(c: Any) -> int:
        with c.cursor() as cur:
            cur.execute("SELECT value FROM shop_setting WHERE key = 'session_epoch'")
            row = cur.fetchone()
            if row is None:
                return 1
            val = row["value"]
            return int(val)

    if conn is not None:
        _cached_epoch = _read(conn)
    else:
        with get_conn() as c:
            _cached_epoch = _read(c)
    return _cached_epoch


def bump_session_epoch(conn: Any) -> int:
    global _cached_epoch
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO shop_setting (key, value)
            VALUES ('session_epoch', '2'::jsonb)
            ON CONFLICT (key) DO UPDATE
            SET value = to_jsonb((shop_setting.value::text)::int + 1)
            RETURNING value
            """
        )
        new_epoch = int(cur.fetchone()["value"])
    _cached_epoch = new_epoch
    return new_epoch


def reset_epoch_cache() -> None:
    global _cached_epoch
    _cached_epoch = None


def is_setup_required(conn: Any) -> bool:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT NOT EXISTS (SELECT 1 FROM operator_credential WHERE revoked_at IS NULL) AS needed"
        )
        return bool(cur.fetchone()["needed"])


def get_shop_name(conn: Any) -> str:
    with conn.cursor() as cur:
        cur.execute("SELECT value->>'name' AS name FROM shop_setting WHERE key = 'shop_contact'")
        row = cur.fetchone()
        if row and row["name"]:
            return str(row["name"])
    return settings.rp_name


def set_session_cookie(
    response: Response,
    *,
    epoch: int,
    iat: int | None = None,
    reauth_at: int | None = None,
) -> dict[str, int]:
    now = int(time.time())
    payload = {
        "epoch": epoch,
        "iat": iat if iat is not None else now,
        "last_seen": now,
        "reauth_at": reauth_at if reauth_at is not None else 0,
    }
    token = _session_serializer().dumps(payload)
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=SLIDING_TIMEOUT_SECONDS,
        path="/",
    )
    return payload


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def set_challenge_cookie(response: Response, payload: dict[str, Any]) -> None:
    token = _challenge_serializer().dumps(payload)
    response.set_cookie(
        key=CHALLENGE_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=CHALLENGE_TTL_SECONDS,
        path="/",
    )


def read_challenge_cookie(request: Request) -> dict[str, Any]:
    token = request.cookies.get(CHALLENGE_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=400,
            detail={"code": "CHALLENGE_EXPIRED", "detail": "Sign-in challenge expired. Please try again."},
        )
    try:
        return _challenge_serializer().loads(token, max_age=CHALLENGE_TTL_SECONDS)
    except (BadSignature, SignatureExpired):
        raise HTTPException(
            status_code=400,
            detail={"code": "CHALLENGE_EXPIRED", "detail": "Sign-in challenge expired. Please try again."},
        )


def clear_challenge_cookie(response: Response) -> None:
    response.delete_cookie(key=CHALLENGE_COOKIE_NAME, path="/")


def read_session(request: Request) -> dict[str, int] | None:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        return None
    try:
        data = _session_serializer().loads(token, max_age=SLIDING_TIMEOUT_SECONDS)
    except (BadSignature, SignatureExpired):
        return None
    now = int(time.time())
    if now - int(data.get("last_seen", 0)) > SLIDING_TIMEOUT_SECONDS:
        return None
    if int(data.get("epoch", -1)) != get_session_epoch():
        return None
    return data


def is_reauth_fresh(session: dict[str, int] | None) -> bool:
    if not session:
        return False
    now = int(time.time())
    return (now - int(session.get("reauth_at", 0))) <= REAUTH_WINDOW_SECONDS


def require_operator(request: Request, response: Response) -> dict[str, int]:
    session = read_session(request)
    if session is None:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "UNAUTHORIZED",
                "detail": "You were signed out for safety. Sign in again to keep working.",
            },
        )
    now = int(time.time())
    if now - int(session.get("last_seen", 0)) > 60:
        set_session_cookie(
            response,
            epoch=int(session["epoch"]),
            iat=int(session["iat"]),
            reauth_at=int(session.get("reauth_at", 0)),
        )
    return session


def require_reauth(request: Request, response: Response) -> dict[str, int]:
    session = require_operator(request, response)
    if not is_reauth_fresh(session):
        raise HTTPException(
            status_code=403,
            detail={
                "code": "REAUTH_REQUIRED",
                "detail": "Unlock with your passkey to continue.",
            },
        )
    return session


def verify_setup_token(provided: str | None) -> bool:
    if not provided or not settings.setup_token:
        return False
    return hmac.compare_digest(provided, settings.setup_token)
