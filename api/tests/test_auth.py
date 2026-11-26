import psycopg
from fastapi.testclient import TestClient

from app.auth import generate_recovery_codes, hash_recovery_code
from tests.conftest import ADMIN_TEST_DSN


def _seed_credential_and_codes() -> list[str]:
    codes = generate_recovery_codes(8)
    with psycopg.connect(ADMIN_TEST_DSN, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO operator_credential (credential_id, public_key, sign_count, label)
                VALUES ('cred-1', %s, 0, 'Test Key')
                """,
                (b"fake-cose-key",),
            )
            for c in codes:
                cur.execute(
                    "INSERT INTO recovery_code (code_hash) VALUES (%s)",
                    (hash_recovery_code(c),),
                )
    return codes


def test_healthz(client: TestClient):
    r = client.get("/api/healthz")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_auth_status_initial(client: TestClient):
    r = client.get("/api/auth/status")
    assert r.status_code == 200
    data = r.json()
    assert data["setup_required"] is True
    assert data["authenticated"] is False
    assert data["reauth_fresh"] is False


def test_register_options_rejects_bad_setup_token(client: TestClient):
    r = client.post("/api/auth/register/options", json={"setup_token": "wrong-token"})
    assert r.status_code == 403
    assert r.json()["code"] == "INVALID_SETUP_TOKEN"


def test_register_options_accepts_valid_setup_token(client: TestClient):
    r = client.post("/api/auth/register/options", json={"setup_token": "test-setup-token"})
    assert r.status_code == 200
    body = r.json()
    assert "challenge" in body
    assert body["rp"]["id"] == "localhost"


def test_protected_route_requires_auth(client: TestClient):
    r = client.post("/api/auth/logout")
    assert r.status_code == 401
    assert r.json()["code"] == "UNAUTHORIZED"


def test_recovery_code_single_use(client: TestClient):
    codes = _seed_credential_and_codes()
    first_code = codes[0]

    # First use succeeds and sets session cookie
    r1 = client.post("/api/auth/recovery", json={"code": first_code})
    assert r1.status_code == 200
    assert r1.json() == {"ok": True}

    status = client.get("/api/auth/status").json()
    assert status["authenticated"] is True
    assert status["reauth_fresh"] is False

    # Second use of the exact same code fails
    r2 = client.post("/api/auth/recovery", json={"code": first_code})
    assert r2.status_code == 401
    assert r2.json()["code"] == "INVALID_RECOVERY_CODE"


def test_reauth_required_when_stale(stale_reauth_client: TestClient):
    r = stale_reauth_client.post("/api/auth/logout-all")
    assert r.status_code == 403
    assert r.json()["code"] == "REAUTH_REQUIRED"


def test_logout_all_invalidates_other_sessions(auth_client: TestClient):
    # Second client with same epoch cookie
    with TestClient(auth_client.app) as second_client:
        from app.auth import SESSION_COOKIE_NAME
        from tests.conftest import make_session_cookie

        second_client.cookies.set(SESSION_COOKIE_NAME, make_session_cookie(epoch=1))
        assert second_client.get("/api/auth/status").json()["authenticated"] is True

        # First client triggers logout-all (with fresh reauth)
        r = auth_client.post("/api/auth/logout-all")
        assert r.status_code == 200
        assert r.json() == {"ok": True}

        # Both sessions are now invalid
        assert auth_client.get("/api/auth/status").json()["authenticated"] is False
        assert second_client.get("/api/auth/status").json()["authenticated"] is False
        assert second_client.post("/api/auth/logout").status_code == 401
