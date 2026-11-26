import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from app.config import settings


def get_sync_state(conn: Any) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute("SELECT value FROM shop_setting WHERE key = 'sync_state'")
        row = cur.fetchone()
        if row and isinstance(row["value"], dict):
            return row["value"]
    return {"last_synced_at": None, "last_status": "never", "last_error": None}


def run_sync(conn: Any) -> dict[str, Any]:
    """One-way sync window: exports patron JSON snapshots and updates sync_state."""
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    sync_dir = Path(settings.sketch_dir) / "_sync"
    sync_dir.mkdir(parents=True, exist_ok=True)

    exported_patrons = 0
    error_msg: str | None = None
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT client_id, public_token FROM client WHERE deleted_at IS NULL AND public_token IS NOT NULL"
            )
            clients = cur.fetchall()
            for c in clients:
                cur.execute("SELECT get_patron_view(%s) AS view_data", (c["public_token"],))
                view = cur.fetchone()["view_data"]
                if view is not None:
                    out_file = sync_dir / f"patron_{c['client_id']}.json"
                    out_file.write_text(json.dumps(view, ensure_ascii=False), encoding="utf-8")
                    exported_patrons += 1

        state = {
            "last_synced_at": now_iso,
            "last_status": "ok",
            "last_error": None,
            "exported_patrons": exported_patrons,
        }
    except Exception as exc:
        error_msg = str(exc)
        state = {
            "last_synced_at": now_iso,
            "last_status": "error",
            "last_error": error_msg,
        }

    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO shop_setting (key, value)
                VALUES ('sync_state', %s::jsonb)
                ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
                """,
                (json.dumps(state),),
            )
    return state
