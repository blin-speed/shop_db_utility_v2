import uuid
from fastapi.testclient import TestClient


def test_garment_progression_undo_and_rework(auth_client: TestClient):
    r = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Priya Nair"},
            "garments": [
                {"garment_type_id": 1, "work_type": "New", "cost": 800, "measurements": {}},
                {"garment_type_id": 1, "work_type": "Alteration", "cost": 250, "measurements": {}},
            ],
            "request_id": str(uuid.uuid4()),
        },
    )
    assert r.status_code == 200
    order_id = r.json()["order_id"]
    client_id = r.json()["client_id"]

    order = auth_client.get(f"/api/orders/{order_id}").json()
    g1_id = order["garments"][0]["garment_id"]
    g2_id = order["garments"][1]["garment_id"]

    # Advance g1 to Ready
    for st in ("Cutting", "Stitching", "Trial", "Ready"):
        res = auth_client.post("/api/garments/status", json={"garment_ids": [g1_id], "status": st})
        assert res.status_code == 200

    # Undo back to Trial with note
    undo = auth_client.post(
        "/api/garments/status",
        json={"garment_ids": [g1_id], "status": "Trial", "note": "Undo status change"},
    )
    assert undo.status_code == 200

    # Move g2 to Ready too
    assert auth_client.post("/api/garments/status", json={"garment_ids": [g2_id], "status": "Ready"}).status_code == 200

    # Deliver both garments
    handover = auth_client.post(
        "/api/delivery/confirm",
        json={"client_id": client_id, "garment_ids": [g1_id, g2_id]},
    )
    assert handover.status_code == 200

    order_after = auth_client.get(f"/api/orders/{order_id}").json()
    assert order_after["status"] == "Delivered"
    assert order_after["final_total"] == 1050.0

    # Send g1 back for rework -> order stays Delivered, rework_count becomes 1
    rw = auth_client.post(
        "/api/garments/status",
        json={"garment_ids": [g1_id], "status": "Stitching", "note": "Sleeve too tight"},
    )
    assert rw.status_code == 200

    order_rework = auth_client.get(f"/api/orders/{order_id}").json()
    assert order_rework["status"] == "Delivered"
    assert order_rework["rework_count"] == 1

    # Measurement edit logs change_log
    patch = auth_client.patch(
        f"/api/garments/{g1_id}",
        json={"measurements": {"fields": {"bust": {"value": 35.0, "unit": "in"}}, "custom": [], "notes": ""}},
    )
    assert patch.status_code == 200
    hist = auth_client.get(f"/api/garments/{g1_id}/history").json()
    assert any(c["field"] == "measurements" for c in hist["changes"])
