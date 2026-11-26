import os
import time
import psycopg
import pytest
from fastapi.testclient import TestClient

os.environ["DATABASE_URL"] = "postgresql://app_worker:dev_worker@localhost:5432/tailor_test"
os.environ["SESSION_SECRET"] = "test-session-secret-at-least-32-chars"
os.environ["SETUP_TOKEN"] = "test-setup-token"
os.environ["RP_ID"] = "localhost"
os.environ["RP_NAME"] = "Test Tailor Shop"
os.environ["RP_ORIGIN"] = "http://localhost:5173"
os.environ["COOKIE_SECURE"] = "false"

from app.auth import (
    SESSION_COOKIE_NAME,
    _session_serializer,
    get_session_epoch,
    reset_epoch_cache,
)
from app.db import close_pool, init_pool
from app.main import app
from app.routes.patron import clear_patron_cache, reset_rate_limits

ADMIN_TEST_DSN = "postgresql://postgres:dev@localhost:5432/tailor_test"
APP_WORKER_TEST_DSN = "postgresql://app_worker:dev_worker@localhost:5432/tailor_test"


def reset_test_db() -> None:
    with psycopg.connect(ADMIN_TEST_DSN, autocommit=True) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                TRUNCATE TABLE
                  change_log,
                  garment_status_log,
                  payment,
                  garment,
                  orders,
                  client,
                  operator_credential,
                  recovery_code
                RESTART IDENTITY CASCADE;
                DELETE FROM shop_setting WHERE key IN ('session_epoch', 'sync_state');
                UPDATE shop_setting
                SET value = '{"name": "Your shop name", "phone": ""}'::jsonb
                WHERE key = 'shop_contact';
                """
            )
    reset_epoch_cache()
    clear_patron_cache()
    reset_rate_limits()


@pytest.fixture(scope="session", autouse=True)
def _db_pool():
    init_pool(APP_WORKER_TEST_DSN)
    yield
    close_pool()


@pytest.fixture(autouse=True)
def _clean_db():
    reset_test_db()
    yield


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def make_session_cookie(*, epoch: int = 1, reauth_at: int | None = None, last_seen: int | None = None) -> str:
    now = int(time.time())
    payload = {
        "epoch": epoch,
        "iat": now,
        "last_seen": last_seen if last_seen is not None else now,
        "reauth_at": reauth_at if reauth_at is not None else now,
    }
    return _session_serializer().dumps(payload)


@pytest.fixture()
def auth_client(client: TestClient):
    epoch = get_session_epoch()
    client.cookies.set(SESSION_COOKIE_NAME, make_session_cookie(epoch=epoch, reauth_at=int(time.time())))
    return client


@pytest.fixture()
def stale_reauth_client(client: TestClient):
    epoch = get_session_epoch()
    stale = int(time.time()) - 400
    client.cookies.set(SESSION_COOKIE_NAME, make_session_cookie(epoch=epoch, reauth_at=stale))
    return client
