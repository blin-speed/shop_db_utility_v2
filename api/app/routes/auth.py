import json
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.auth import (
    b64u_decode,
    b64u_encode,
    bump_session_epoch,
    clear_challenge_cookie,
    clear_session_cookie,
    generate_recovery_codes,
    get_session_epoch,
    get_shop_name,
    hash_recovery_code,
    is_reauth_fresh,
    is_setup_required,
    read_challenge_cookie,
    read_session,
    require_operator,
    require_reauth,
    set_challenge_cookie,
    set_session_cookie,
    verify_setup_token,
)
from app.config import settings
from app.db import get_conn

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _expected_origin(request: Request) -> str:
    origin = request.headers.get("origin")
    if settings.rp_id == "localhost" and origin in ("http://localhost:8000", "http://localhost:5173"):
        return origin
    return settings.rp_origin


class RegisterOptionsIn(BaseModel):
    setup_token: str | None = None
    label: str | None = None


class RegisterVerifyIn(BaseModel):
    credential: dict[str, Any]
    label: str | None = None


class LoginVerifyIn(BaseModel):
    credential: dict[str, Any]


class RecoveryIn(BaseModel):
    code: str


@router.get("/status")
def auth_status(request: Request):
    with get_conn() as conn:
        setup_req = is_setup_required(conn)
        shop_name = get_shop_name(conn)
    session = read_session(request)
    return {
        "setup_required": setup_req,
        "authenticated": session is not None,
        "reauth_fresh": is_reauth_fresh(session),
        "shop_name": shop_name,
        "patron_base_url": settings.patron_base_url.rstrip("/"),
    }


@router.post("/register/options")
def register_options(body: RegisterOptionsIn, request: Request, response: Response):
    with get_conn() as conn:
        setup_req = is_setup_required(conn)
        if setup_req:
            if not verify_setup_token(body.setup_token):
                raise HTTPException(
                    status_code=403,
                    detail={"code": "INVALID_SETUP_TOKEN", "detail": "Invalid setup token."},
                )
        else:
            require_operator(request, response)

        with conn.cursor() as cur:
            cur.execute(
                "SELECT credential_id FROM operator_credential WHERE revoked_at IS NULL"
            )
            existing = [
                PublicKeyCredentialDescriptor(id=b64u_decode(row["credential_id"]))
                for row in cur.fetchall()
            ]
        shop_name = get_shop_name(conn)

    options = generate_registration_options(
        rp_id=settings.rp_id,
        rp_name=shop_name or settings.rp_name,
        user_id=b"operator",
        user_name="operator",
        user_display_name="Shop Operator",
        exclude_credentials=existing,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
    )
    set_challenge_cookie(
        response,
        {
            "purpose": "register",
            "challenge": b64u_encode(options.challenge),
            "setup_token_ok": setup_req,
        },
    )
    return json.loads(options_to_json(options))


@router.post("/register/verify")
def register_verify(body: RegisterVerifyIn, request: Request, response: Response):
    challenge_data = read_challenge_cookie(request)
    if challenge_data.get("purpose") != "register":
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_CHALLENGE", "detail": "Invalid registration challenge."},
        )

    with get_conn() as conn:
        setup_req = is_setup_required(conn)
        if not setup_req:
            require_operator(request, response)

        try:
            verification = verify_registration_response(
                credential=body.credential,
                expected_challenge=b64u_decode(challenge_data["challenge"]),
                expected_rp_id=settings.rp_id,
                expected_origin=_expected_origin(request),
                require_user_verification=False,
            )
        except Exception:
            raise HTTPException(
                status_code=400,
                detail={"code": "WEBAUTHN_FAILED", "detail": "Could not verify passkey."},
            )

        cred_id = b64u_encode(verification.credential_id)
        pub_key = verification.credential_public_key
        sign_count = verification.sign_count

        recovery_codes: list[str] = []
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO operator_credential (credential_id, public_key, sign_count, label)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (cred_id, pub_key, sign_count, body.label or "Primary passkey"),
                )
                if setup_req:
                    recovery_codes = generate_recovery_codes(8)
                    for code in recovery_codes:
                        cur.execute(
                            "INSERT INTO recovery_code (code_hash) VALUES (%s)",
                            (hash_recovery_code(code),),
                        )

        epoch = get_session_epoch(conn)

    clear_challenge_cookie(response)
    now = int(time.time())
    set_session_cookie(response, epoch=epoch, iat=now, reauth_at=now)
    return {"ok": True, "recovery_codes": recovery_codes}


def _load_active_credentials(conn: Any) -> list[dict[str, Any]]:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT credential_id, public_key, sign_count
            FROM operator_credential
            WHERE revoked_at IS NULL
            """
        )
        return cur.fetchall()


@router.post("/login/options")
def login_options(response: Response):
    with get_conn() as conn:
        creds = _load_active_credentials(conn)
    if not creds:
        raise HTTPException(
            status_code=400,
            detail={"code": "SETUP_REQUIRED", "detail": "Set up your shop first."},
        )

    options = generate_authentication_options(
        rp_id=settings.rp_id,
        allow_credentials=[
            PublicKeyCredentialDescriptor(id=b64u_decode(row["credential_id"]))
            for row in creds
        ],
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    set_challenge_cookie(
        response,
        {"purpose": "login", "challenge": b64u_encode(options.challenge)},
    )
    return json.loads(options_to_json(options))


@router.post("/login/verify")
def login_verify(body: LoginVerifyIn, request: Request, response: Response):
    challenge_data = read_challenge_cookie(request)
    if challenge_data.get("purpose") != "login":
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_CHALLENGE", "detail": "Invalid sign-in challenge."},
        )

    raw_id = body.credential.get("id") or body.credential.get("rawId")
    if not raw_id:
        raise HTTPException(
            status_code=400,
            detail={"code": "WEBAUTHN_FAILED", "detail": "Missing passkey identifier."},
        )

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT credential_id, public_key, sign_count
                FROM operator_credential
                WHERE credential_id = %s AND revoked_at IS NULL
                """,
                (raw_id,),
            )
            cred = cur.fetchone()
        if not cred:
            raise HTTPException(
                status_code=401,
                detail={"code": "WEBAUTHN_FAILED", "detail": "Passkey not recognised."},
            )

        try:
            verification = verify_authentication_response(
                credential=body.credential,
                expected_challenge=b64u_decode(challenge_data["challenge"]),
                expected_rp_id=settings.rp_id,
                expected_origin=_expected_origin(request),
                credential_public_key=bytes(cred["public_key"]),
                credential_current_sign_count=int(cred["sign_count"]),
                require_user_verification=False,
            )
        except Exception:
            raise HTTPException(
                status_code=401,
                detail={"code": "WEBAUTHN_FAILED", "detail": "Could not verify passkey."},
            )

        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE operator_credential SET sign_count = %s WHERE credential_id = %s",
                    (verification.new_sign_count, cred["credential_id"]),
                )
        epoch = get_session_epoch(conn)

    clear_challenge_cookie(response)
    now = int(time.time())
    set_session_cookie(response, epoch=epoch, iat=now, reauth_at=now)
    return {"ok": True}


@router.post("/recovery")
def recovery_login(body: RecoveryIn, response: Response):
    code_hash = hash_recovery_code(body.code)
    with get_conn() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE recovery_code
                    SET used_at = now()
                    WHERE code_hash = %s AND used_at IS NULL
                    RETURNING code_hash
                    """,
                    (code_hash,),
                )
                row = cur.fetchone()
        if not row:
            raise HTTPException(
                status_code=401,
                detail={
                    "code": "INVALID_RECOVERY_CODE",
                    "detail": "That recovery code is invalid or already used.",
                },
            )
        epoch = get_session_epoch(conn)

    now = int(time.time())
    set_session_cookie(response, epoch=epoch, iat=now, reauth_at=0)
    return {"ok": True}


@router.post("/reauth/options")
def reauth_options(response: Response, _session: dict = Depends(require_operator)):
    with get_conn() as conn:
        creds = _load_active_credentials(conn)
    options = generate_authentication_options(
        rp_id=settings.rp_id,
        allow_credentials=[
            PublicKeyCredentialDescriptor(id=b64u_decode(row["credential_id"]))
            for row in creds
        ],
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    set_challenge_cookie(
        response,
        {"purpose": "reauth", "challenge": b64u_encode(options.challenge)},
    )
    return json.loads(options_to_json(options))


@router.post("/reauth/verify")
def reauth_verify(
    body: LoginVerifyIn,
    request: Request,
    response: Response,
    session: dict = Depends(require_operator),
):
    challenge_data = read_challenge_cookie(request)
    if challenge_data.get("purpose") != "reauth":
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_CHALLENGE", "detail": "Invalid unlock challenge."},
        )

    raw_id = body.credential.get("id") or body.credential.get("rawId")
    if not raw_id:
        raise HTTPException(
            status_code=400,
            detail={"code": "WEBAUTHN_FAILED", "detail": "Missing passkey identifier."},
        )

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT credential_id, public_key, sign_count
                FROM operator_credential
                WHERE credential_id = %s AND revoked_at IS NULL
                """,
                (raw_id,),
            )
            cred = cur.fetchone()
        if not cred:
            raise HTTPException(
                status_code=401,
                detail={"code": "WEBAUTHN_FAILED", "detail": "Passkey not recognised."},
            )

        try:
            verification = verify_authentication_response(
                credential=body.credential,
                expected_challenge=b64u_decode(challenge_data["challenge"]),
                expected_rp_id=settings.rp_id,
                expected_origin=_expected_origin(request),
                credential_public_key=bytes(cred["public_key"]),
                credential_current_sign_count=int(cred["sign_count"]),
                require_user_verification=False,
            )
        except Exception:
            raise HTTPException(
                status_code=401,
                detail={"code": "WEBAUTHN_FAILED", "detail": "Could not verify passkey."},
            )

        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE operator_credential SET sign_count = %s WHERE credential_id = %s",
                    (verification.new_sign_count, cred["credential_id"]),
                )

    clear_challenge_cookie(response)
    now = int(time.time())
    set_session_cookie(
        response,
        epoch=int(session["epoch"]),
        iat=int(session["iat"]),
        reauth_at=now,
    )
    return {"ok": True}


@router.post("/logout")
def logout(response: Response, _session: dict = Depends(require_operator)):
    clear_session_cookie(response)
    return {"ok": True}


@router.post("/logout-all")
def logout_all(response: Response, _session: dict = Depends(require_reauth)):
    with get_conn() as conn:
        with conn.transaction():
            bump_session_epoch(conn)
    clear_session_cookie(response)
    return {"ok": True}
