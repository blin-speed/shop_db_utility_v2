import uuid
from fastapi.testclient import TestClient


def test_fifo_delivery_overpay_credit_and_revoke(auth_client: TestClient):
    # Create client + Order #1 (900)
    o1 = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Meera"},
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 900, "measurements": {}}],
            "request_id": str(uuid.uuid4()),
        },
    ).json()
    cid = o1["client_id"]

    # Order #2 (1000)
    o2 = auth_client.post(
        "/api/orders",
        json={
            "client_id": cid,
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 1000, "measurements": {}}],
            "request_id": str(uuid.uuid4()),
        },
    ).json()

    # Smart picker includes Meera
    cands = auth_client.get("/api/delivery/candidates").json()
    assert any(c["client_id"] == cid and c["total_due"] == 1900.0 for c in cands)

    # Preview 1500 untagged -> FIFO: Order #1 900/0, Order #2 600/400
    prev = auth_client.post(
        "/api/delivery/preview",
        json={"client_id": cid, "payment": {"amount": 1500, "method": "UPI"}},
    )
    assert prev.status_code == 200
    orders_prev = prev.json()["orders"]
    assert orders_prev[0]["paid"] == 900.0 and orders_prev[0]["due"] == 0.0
    assert orders_prev[1]["paid"] == 600.0 and orders_prev[1]["due"] == 400.0

    # Dry-run did not persist
    assert auth_client.get(f"/api/orders/{o1['order_id']}").json()["paid"] == 0.0

    # Overpay 2200 -> 300 credit
    pay = auth_client.post(
        "/api/payments",
        json={"client_id": cid, "amount": 2200, "method": "Cash", "request_id": str(uuid.uuid4())},
    )
    assert pay.status_code == 200
    pid = pay.json()["payment_id"]

    client_detail = auth_client.get(f"/api/clients/{cid}").json()
    assert client_detail["credit"] == 300.0

    # Partial refund 200 linked to pid
    ref = auth_client.post(
        "/api/payments/refund",
        json={
            "client_id": cid,
            "refund_of_payment_id": pid,
            "amount": 200,
            "method": "Cash",
            "request_id": str(uuid.uuid4()),
        },
    )
    assert ref.status_code == 200
    rid = ref.json()["payment_id"]

    # Revoke-preview on parent payment blocked by linked refund (409 LINKED_REFUND)
    rp = auth_client.post(f"/api/payments/{pid}/revoke-preview")
    assert rp.status_code == 409
    assert rp.json()["code"] == "LINKED_REFUND"

    # Revoke refund first, then revoke payment
    assert auth_client.post(f"/api/payments/{rid}/revoke", json={"reason": "Undo refund"}).status_code == 200
    assert auth_client.post(f"/api/payments/{pid}/revoke", json={"reason": "Wrong customer"}).status_code == 200

    # Dues restored to 1900
    assert auth_client.get(f"/api/clients/{cid}").json()["total_due"] == 1900.0


def test_cancel_order_with_advance_credit_vs_refund(auth_client: TestClient):
    o = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Kavita"},
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 1000, "measurements": {}}],
            "advance": {"amount": 300, "method": "Cash", "request_id": str(uuid.uuid4())},
            "request_id": str(uuid.uuid4()),
        },
    ).json()
    cid = o["client_id"]
    oid = o["order_id"]

    # Cancel with refund
    res = auth_client.post(
        f"/api/orders/{oid}/cancel",
        json={
            "note": "Client cancelled",
            "refund": {"amount": 300, "method": "Cash", "request_id": str(uuid.uuid4())},
        },
    )
    assert res.status_code == 200
    assert auth_client.get(f"/api/clients/{cid}").json()["credit"] == 0.0
    assert auth_client.get(f"/api/orders/{oid}").json()["status"] == "Cancelled"
