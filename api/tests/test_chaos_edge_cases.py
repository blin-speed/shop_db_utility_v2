import uuid
import psycopg
from fastapi.testclient import TestClient

from tests.conftest import APP_WORKER_TEST_DSN


def test_ch01_ch02_idempotent_order_and_delivery_retry(auth_client: TestClient):
    req_id = str(uuid.uuid4())
    payload = {
        "new_client": {"name": "Idempotent User"},
        "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 500, "measurements": {}}],
        "request_id": req_id,
    }
    r1 = auth_client.post("/api/orders", json=payload)
    r2 = auth_client.post("/api/orders", json=payload)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json()["order_id"] == r2.json()["order_id"]

    oid = r1.json()["order_id"]
    cid = r1.json()["client_id"]
    gid = auth_client.get(f"/api/orders/{oid}").json()["garments"][0]["garment_id"]
    auth_client.post("/api/garments/status", json={"garment_ids": [gid], "status": "Ready"})

    pay_req_id = str(uuid.uuid4())
    d_payload = {
        "client_id": cid,
        "garment_ids": [gid],
        "payment": {"amount": 500, "method": "Cash", "request_id": pay_req_id},
    }
    d1 = auth_client.post("/api/delivery/confirm", json=d_payload)
    assert d1.status_code == 200
    assert d1.json()["already_recorded"] is False

    # Retry with same payment request_id -> clean 200 idempotent response
    d2 = auth_client.post("/api/delivery/confirm", json=d_payload)
    assert d2.status_code == 200
    assert d2.json()["already_recorded"] is True
    assert d2.json()["payment_id"] == d1.json()["payment_id"]


def test_ch03_to_ch09_garment_and_order_guards(auth_client: TestClient):
    o = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Guard Client"},
            "garments": [
                {"garment_type_id": 1, "work_type": "New", "cost": None, "measurements": {}},
                {"garment_type_id": 1, "work_type": "New", "cost": 400, "measurements": {}},
            ],
            "request_id": str(uuid.uuid4()),
        },
    ).json()
    cid = o["client_id"]
    oid = o["order_id"]
    garments = auth_client.get(f"/api/orders/{oid}").json()["garments"]
    g_unpriced = garments[0]["garment_id"]
    g_priced = garments[1]["garment_id"]

    # CH-04: handover while in Received -> 400 NOT_READY
    assert auth_client.post("/api/delivery/confirm", json={"client_id": cid, "garment_ids": [g_unpriced]}).json()["code"] == "NOT_READY"

    # CH-03: handover unpriced Ready garment -> 400 PRICE_REQUIRED
    auth_client.post("/api/garments/status", json={"garment_ids": [g_unpriced], "status": "Ready"})
    r_unpriced = auth_client.post("/api/delivery/confirm", json={"client_id": cid, "garment_ids": [g_unpriced]})
    assert r_unpriced.status_code == 400
    assert r_unpriced.json()["code"] == "PRICE_REQUIRED"

    # CH-06: Delivered via /garments/status -> 400
    assert auth_client.post("/api/garments/status", json={"garment_ids": [g_priced], "status": "Delivered"}).status_code == 400

    # CH-07: backwards with blank note -> 400 NOTE_REQUIRED
    auth_client.post("/api/garments/status", json={"garment_ids": [g_priced], "status": "Stitching"})
    r_blank = auth_client.post("/api/garments/status", json={"garment_ids": [g_priced], "status": "Cutting", "note": "   "})
    assert r_blank.status_code == 400
    assert r_blank.json()["code"] == "NOTE_REQUIRED"

    # Deliver g_priced
    auth_client.post("/api/garments/status", json={"garment_ids": [g_priced], "status": "Ready"})
    assert auth_client.post("/api/delivery/confirm", json={"client_id": cid, "garment_ids": [g_priced]}).status_code == 200

    # CH-05: edit cost after handover -> 409 COST_LOCKED
    r_lock = auth_client.patch(f"/api/garments/{g_priced}", json={"garment_cost": 999})
    assert r_lock.status_code == 409
    assert r_lock.json()["code"] == "COST_LOCKED"

    # CH-09: cancel order with delivered garment -> 409 CANNOT_CANCEL
    r_cancel = auth_client.post(f"/api/orders/{oid}/cancel", json={"note": "Try cancel"})
    assert r_cancel.status_code == 409
    assert r_cancel.json()["code"] == "CANNOT_CANCEL"

    # CH-08: cancel g_unpriced then try to reactivate -> 409 CANNOT_CANCEL
    assert auth_client.post("/api/garments/status", json={"garment_ids": [g_unpriced], "status": "Cancelled"}).status_code == 200
    r_react = auth_client.post("/api/garments/status", json={"garment_ids": [g_unpriced], "status": "Received", "note": "Reopen"})
    assert r_react.status_code == 409
    assert r_react.json()["code"] == "CANNOT_CANCEL"


def test_ch11_ch12_ch13_ch14_ch16_ch17_ch23(auth_client: TestClient):
    # CH-13: zero garments rejected
    r_zero = auth_client.post(
        "/api/orders",
        json={"new_client": {"name": "Zero"}, "garments": [], "request_id": str(uuid.uuid4())},
    )
    assert r_zero.status_code == 400
    assert r_zero.json()["code"] == "NO_GARMENTS"

    # CH-13: negative cost rejected by Pydantic (422)
    r_neg = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Neg"},
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": -10, "measurements": {}}],
            "request_id": str(uuid.uuid4()),
        },
    )
    assert r_neg.status_code == 422

    # Create two clients for CH-12 & CH-14
    c1 = auth_client.post("/api/clients", json={"client_name": "Client A"}).json()["client_id"]
    o2 = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Client B"},
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 500, "measurements": {}}],
            "request_id": str(uuid.uuid4()),
        },
    ).json()

    # CH-14: cross-client payment tampering
    r_cross = auth_client.post(
        "/api/payments",
        json={"client_id": c1, "order_id": o2["order_id"], "amount": 100, "method": "Cash", "request_id": str(uuid.uuid4())},
    )
    assert r_cross.status_code == 400
    assert r_cross.json()["code"] == "CLIENT_MISMATCH"

    # CH-12: refund exceeds original payment
    p = auth_client.post(
        "/api/payments",
        json={"client_id": c1, "amount": 500, "method": "Cash", "request_id": str(uuid.uuid4())},
    ).json()["payment_id"]
    assert auth_client.post(
        "/api/payments/refund",
        json={"client_id": c1, "refund_of_payment_id": p, "amount": 300, "method": "Cash", "request_id": str(uuid.uuid4())},
    ).status_code == 200
    r_ex = auth_client.post(
        "/api/payments/refund",
        json={"client_id": c1, "refund_of_payment_id": p, "amount": 300, "method": "Cash", "request_id": str(uuid.uuid4())},
    )
    assert r_ex.status_code == 400
    assert r_ex.json()["code"] == "REFUND_EXCEEDS"

    # CH-11: revoke with blank reason
    r_rev_blank = auth_client.post(f"/api/payments/{p}/revoke", json={"reason": "  "})
    assert r_rev_blank.status_code == 400
    assert r_rev_blank.json()["code"] == "REASON_REQUIRED"

    # CH-16: patron token fuzzing
    for bad in ("short", "x" * 64, "' OR 1=1 --"):
        assert auth_client.get(f"/api/patron/{bad}").status_code == 404

    # CH-17: sketch path traversal
    assert auth_client.get("/api/sketches/..%2F..%2F.env").status_code in (400, 404)

    # CH-23: app_worker SQL privilege isolation
    with psycopg.connect(APP_WORKER_TEST_DSN, autocommit=True) as conn:
        with conn.cursor() as cur:
            for bad_sql in (
                "DELETE FROM garment_status_log",
                "UPDATE payment SET amount = 1",
                "DROP TABLE orders",
            ):
                try:
                    cur.execute(bad_sql)
                    assert False, f"Expected permission error for: {bad_sql}"
                except psycopg.errors.InsufficientPrivilege:
                    pass
