import json
import uuid
from fastapi.testclient import TestClient


def test_patron_isolation_headers_and_token_rotation(auth_client: TestClient):
    o = auth_client.post(
        "/api/orders",
        json={
            "new_client": {
                "name": "Ananya",
                "phone": "+91 99999 88888",
                "address": "Secret Home Address",
                "notes": "Private tailor note",
            },
            "garments": [
                {"garment_type_id": 1, "work_type": "New", "cost": 750, "measurements": {}},
            ],
            "advance": {"amount": 250, "method": "Cash", "request_id": str(uuid.uuid4())},
            "request_id": str(uuid.uuid4()),
        },
    ).json()
    cid = o["client_id"]
    token = o["public_token"]

    # Unauthenticated request works
    with TestClient(auth_client.app) as anon:
        res = anon.get(f"/api/patron/{token}")
        assert res.status_code == 200
        assert res.headers.get("X-Robots-Tag") == "noindex, nofollow"
        assert res.headers.get("Referrer-Policy") == "no-referrer"

        raw_text = json.dumps(res.json())
        assert "Ananya" in raw_text
        assert "+91 99999 88888" not in raw_text
        assert "Secret Home Address" not in raw_text
        assert "Private tailor note" not in raw_text

    # Rotate token -> old token returns 404 immediately, new token works
    rot = auth_client.post(f"/api/clients/{cid}/rotate-token")
    assert rot.status_code == 200
    new_token = rot.json()["public_token"]
    assert new_token != token

    assert auth_client.get(f"/api/patron/{token}").status_code == 404
    assert auth_client.get(f"/api/patron/{new_token}").status_code == 200

    # Anonymise -> token stops working, name becomes Anonymised client, payments preserved
    anon_res = auth_client.post(f"/api/clients/{cid}/anonymise")
    assert anon_res.status_code == 200
    assert auth_client.get(f"/api/patron/{new_token}").status_code == 404

    client_row = auth_client.get(f"/api/clients/{cid}").json()
    assert client_row["client_name"] == "Anonymised client"
    assert client_row["phone_no"] is None
    assert len(auth_client.get("/api/payments", params={"client_id": cid}).json()) == 1


def test_sync_exports_masked_patron_snapshot(auth_client: TestClient, tmp_path, monkeypatch):
    monkeypatch.setattr("app.config.settings.sketch_dir", str(tmp_path))
    o = auth_client.post(
        "/api/orders",
        json={
            "new_client": {"name": "Sync Patron"},
            "garments": [{"garment_type_id": 1, "work_type": "New", "cost": 500, "measurements": {}}],
            "request_id": str(uuid.uuid4()),
        },
    ).json()

    sync_res = auth_client.post("/api/sync/run")
    assert sync_res.status_code == 200
    body = sync_res.json()
    assert body["last_status"] == "ok"
    assert body["exported_patrons"] >= 1

    snap = json.loads((tmp_path / "_sync" / f"patron_{o['client_id']}.json").read_text(encoding="utf-8"))
    assert snap["client_name"] == "Sync Patron"
    assert snap["orders"][0]["order_code"].startswith("TF-")
    assert "order_id" not in snap["orders"][0]
