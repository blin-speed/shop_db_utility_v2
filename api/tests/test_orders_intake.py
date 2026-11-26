import base64
import uuid
from fastapi.testclient import TestClient


def test_new_customer_atomic_intake_and_sketch(auth_client: TestClient, tmp_path, monkeypatch):
    monkeypatch.setattr("app.config.settings.sketch_dir", str(tmp_path))

    png_b64 = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n").decode("ascii")
    sk_resp = auth_client.post(
        "/api/sketches",
        json={
            "source_json": {"version": 1, "aspect": 1.5, "strokes": []},
            "preview_png_base64": png_b64,
        },
    )
    assert sk_resp.status_code == 200
    sk = sk_resp.json()

    req_id = str(uuid.uuid4())
    adv_id = str(uuid.uuid4())
    r = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Mrs. Sharma", "phone": "+91 98200 11223", "address": "12 MG Road"},
            "discount": 0,
            "garments": [
                {
                    "garment_type_id": 1,
                    "work_type": "New",
                    "cost": 600,
                    "measurements": {"fields": {"bust": {"value": 34.5, "unit": "in"}}, "custom": [], "notes": ""},
                    "sketches": [sk],
                },
                {
                    "garment_type_id": 2,
                    "work_type": "New",
                    "cost": None,
                    "measurements": {"fields": {}, "custom": [], "notes": ""},
                },
            ],
            "advance": {"amount": 500, "method": "Cash", "request_id": adv_id},
            "request_id": req_id,
        },
    )
    assert r.status_code == 200
    created = r.json()
    assert created["client_name"] == "Mrs. Sharma"
    assert created["public_token"]

    order = auth_client.get(f"/api/orders/{created['order_id']}").json()
    assert len(order["garments"]) == 2
    assert order["price_pending"] is True
    assert order["priced_subtotal"] == 600.0
    assert order["advance"] == 500.0

    # Duplicate check (BT-02)
    dup = auth_client.get("/api/clients/check", params={"name": "Sharma", "phone": "+91 98200 11223"}).json()
    assert dup["phone_match"]["client_name"] == "Mrs. Sharma"
    assert len(dup["name_matches"]) == 1

    # Home reflects active order
    home = auth_client.get("/api/home").json()
    assert home["active_orders"] == 1
    assert home["total_clients"] == 1


def test_measurement_sets_import_and_garment_types(auth_client: TestClient):
    type_name = f"Jodhpuri_{uuid.uuid4().hex[:6]}"
    gt = auth_client.post(
        "/api/garment-types",
        json={
            "name": type_name,
            "measurement_fields": [
                {"field": "chest", "label": "Chest", "group": "Upper", "unit": "in"},
                {"field": "length", "label": "Length", "group": "Lower", "unit": "in"},
            ],
        },
    )
    assert gt.status_code == 200
    gt_id = gt.json()["garment_type_id"]

    # Duplicate name blocked
    gt_dup = auth_client.post("/api/garment-types", json={"name": type_name.lower(), "measurement_fields": []})
    assert gt_dup.status_code == 409
    assert gt_dup.json()["code"] == "DUPLICATE_TYPE"

    r = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Mr. Verma"},
            "garments": [
                {
                    "garment_type_id": gt_id,
                    "work_type": "New",
                    "cost": 4500,
                    "measurements": {"fields": {"chest": {"value": 40, "unit": "in"}}, "custom": [], "notes": ""},
                }
            ],
            "request_id": str(uuid.uuid4()),
        },
    )
    assert r.status_code == 200
    cid = r.json()["client_id"]

    sets = auth_client.get(
        "/api/measurement-sets",
        params={"client_id": cid, "garment_type_id": gt_id, "scope": "client"},
    ).json()
    assert len(sets) == 1
    assert sets[0]["measurements"]["fields"]["chest"]["value"] == 40
