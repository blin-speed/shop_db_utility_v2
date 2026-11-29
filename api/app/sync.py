from datetime import datetime, timezone
import json
from pathlib import Path
import shutil
import subprocess
from typing import Any
import urllib.request

import psycopg

from app.config import settings
from app.order_codes import encode_order_id
from app.storage import _sketch_root


def mask_patron_view(view: dict[str, Any]) -> dict[str, Any]:
    """Strip sequential numeric order_id and attach opaque order_code."""
    return {
        **view,
        "orders": [
            {
                **{k: v for k, v in o.items() if k != "order_id"},
                "order_code": encode_order_id(o["order_id"]),
            }
            for o in (view.get("orders") or [])
        ],
    }


def get_sync_state(conn: Any) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute("SELECT value FROM shop_setting WHERE key = 'sync_state'")
        row = cur.fetchone()
        if row and isinstance(row["value"], dict):
            return row["value"]
    return {"last_synced_at": None, "last_status": "never", "last_error": None}


def get_sync_prefs(conn: Any) -> dict[str, Any]:
    with conn.cursor() as cur:
        cur.execute("SELECT value FROM shop_setting WHERE key = 'sync_prefs'")
        row = cur.fetchone()
        if row and isinstance(row["value"], dict):
            return {"smart_sync": bool(row["value"].get("smart_sync", True))}
    return {"smart_sync": True}


def _http_headers() -> dict[str, str]:
    headers = {"Content-Type": "application/json"}
    if settings.patron_sync_secret:
        headers["Authorization"] = f"Bearer {settings.patron_sync_secret}"
    return headers


def fetch_neon_status() -> dict[str, Any]:
    url = (settings.patron_sync_url or "").strip()
    if not url:
        return {"configured": False}
    if url.startswith(("http://", "https://")):
        sep = "&" if "?" in url else "?"
        req = urllib.request.Request(f"{url}{sep}action=status", headers=_http_headers(), method="GET")
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return {"configured": True, **data}
    if url.startswith(("postgresql://", "postgres://")):
        with psycopg.connect(url) as remote:
            with remote.cursor() as rcur:
                rcur.execute(
                    """
                    SELECT pg_database_size(current_database())::bigint,
                           COALESCE(pg_total_relation_size(to_regclass('public.patron_mirror')), 0)::bigint
                    """
                )
                db_bytes, table_bytes = rcur.fetchone()
                rcur.execute(
                    """
                    SELECT client_id, token, payload->>'client_name',
                           COALESCE(jsonb_array_length(payload->'orders'), 0)::int,
                           COALESCE((payload->>'total_due')::numeric, 0)::float8,
                           pg_column_size(payload)::int,
                           updated_at
                    FROM patron_mirror
                    ORDER BY COALESCE(jsonb_array_length(payload->'orders'), 0) DESC, updated_at DESC, client_id ASC
                    """
                )
                clients = [
                    {
                        "client_id": int(r[0]),
                        "token": r[1],
                        "client_name": r[2] or "Unknown",
                        "order_count": int(r[3] or 0),
                        "total_due": float(r[4] or 0),
                        "payload_bytes": int(r[5] or 0),
                        "updated_at": r[6].isoformat() if r[6] else None,
                    }
                    for r in rcur.fetchall()
                ]
        return {
            "configured": True,
            "ok": True,
            "db_bytes": int(db_bytes or 0),
            "table_bytes": int(table_bytes or 0),
            "quota_bytes": 1024 * 1024 * 1024,
            "token_count": len(clients),
            "total_orders": sum(c["order_count"] for c in clients),
            "clients": clients,
        }
    raise ValueError("Unsupported PATRON_SYNC_URL scheme")


def run_neon_action(action: str, client_id: int | None = None) -> dict[str, Any]:
    url = (settings.patron_sync_url or "").strip()
    if not url:
        return {"configured": False}
    payload: dict[str, Any]
    if action == "prune_empty":
        payload = {"prune_empty": True}
    elif action == "purge_all":
        payload = {"purge_all": True}
    elif action == "vacuum":
        payload = {"vacuum": True}
    elif action == "revoke_client" and client_id is not None:
        payload = {"revoke_client_id": int(client_id)}
    else:
        raise ValueError("Invalid Neon action")

    if url.startswith(("http://", "https://")):
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers=_http_headers(),
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))

    if url.startswith(("postgresql://", "postgres://")):
        with psycopg.connect(url, autocommit=True) as remote:
            with remote.cursor() as rcur:
                if action == "prune_empty":
                    rcur.execute("DELETE FROM patron_mirror WHERE COALESCE(jsonb_array_length(payload->'orders'), 0) = 0")
                    return {"ok": True, "deleted": rcur.rowcount}
                if action == "purge_all":
                    rcur.execute("SELECT COUNT(*) FROM patron_mirror")
                    cnt = rcur.fetchone()[0]
                    rcur.execute("TRUNCATE TABLE patron_mirror")
                    return {"ok": True, "deleted": int(cnt)}
                if action == "vacuum":
                    rcur.execute("VACUUM FULL patron_mirror")
                    return {"ok": True}
                if action == "revoke_client" and client_id is not None:
                    rcur.execute("DELETE FROM patron_mirror WHERE client_id = %s", (int(client_id),))
                    return {"ok": True, "deleted": rcur.rowcount}
    raise ValueError("Unsupported PATRON_SYNC_URL scheme")


def _push_to_cloud(records: list[dict[str, Any]], active_tokens: list[str]) -> int:
    url = (settings.patron_sync_url or "").strip()
    if not url:
        return 0

    if url.startswith(("postgresql://", "postgres://")):
        with psycopg.connect(url, autocommit=False) as remote:
            with remote.cursor() as rcur:
                for rec in records:
                    rcur.execute(
                        """
                        INSERT INTO patron_mirror (token, client_id, payload, updated_at)
                        VALUES (%s, %s, %s::jsonb, now())
                        ON CONFLICT (token) DO UPDATE
                        SET client_id = EXCLUDED.client_id,
                            payload = EXCLUDED.payload,
                            updated_at = now()
                        """,
                        (rec["token"], rec["client_id"], json.dumps(rec["payload"], ensure_ascii=False)),
                    )
                if active_tokens:
                    rcur.execute(
                        "DELETE FROM patron_mirror WHERE token <> ALL(%s::text[])",
                        (active_tokens,),
                    )
                else:
                    rcur.execute("DELETE FROM patron_mirror")
            remote.commit()
        return len(records)

    if url.startswith(("http://", "https://")):
        headers = {"Content-Type": "application/json"}
        if settings.patron_sync_secret:
            headers["Authorization"] = f"Bearer {settings.patron_sync_secret}"
        req = urllib.request.Request(
            url,
            data=json.dumps({"records": records, "active_tokens": active_tokens}, ensure_ascii=False).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            if resp.status >= 400:
                raise RuntimeError(f"Cloud sync endpoint returned HTTP {resp.status}")
        return len(records)

    raise ValueError("Unsupported PATRON_SYNC_URL scheme")


def revoke_patron_mirror_client(client_id: int) -> None:
    """Best-effort immediate removal of rotated/archived client from cloud mirror."""
    url = (settings.patron_sync_url or "").strip()
    if not url:
        return
    try:
        if url.startswith(("postgresql://", "postgres://")):
            with psycopg.connect(url, autocommit=True) as remote:
                with remote.cursor() as rcur:
                    rcur.execute("DELETE FROM patron_mirror WHERE client_id = %s", (client_id,))
        elif url.startswith(("http://", "https://")):
            headers = {"Content-Type": "application/json"}
            if settings.patron_sync_secret:
                headers["Authorization"] = f"Bearer {settings.patron_sync_secret}"
            req = urllib.request.Request(
                url,
                data=json.dumps({"revoke_client_id": client_id}).encode("utf-8"),
                headers=headers,
                method="POST",
            )
            urllib.request.urlopen(req, timeout=5).close()
    except Exception:
        pass


def _run_local_backup() -> str | None:
    backup_dir = _sketch_root() / "_backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    dump_path = backup_dir / f"tailor_{ts}.dump"

    if shutil.which("pg_dump"):
        cmd = ["pg_dump", "-Fc", "-f", str(dump_path), settings.database_url]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if proc.returncode != 0:
            return None
    elif shutil.which("docker"):
        proc = subprocess.run(
            ["docker", "exec", "tailor-pg", "pg_dump", "-U", "postgres", "-Fc", "tailor_dev"],
            capture_output=True,
            timeout=60,
        )
        if proc.returncode != 0 or not proc.stdout:
            return None
        dump_path.write_bytes(proc.stdout)
    else:
        return None

    if settings.age_recipient and shutil.which("age"):
        enc_path = backup_dir / f"tailor_{ts}.dump.age"
        enc = subprocess.run(
            ["age", "-r", settings.age_recipient, "-o", str(enc_path), str(dump_path)],
            capture_output=True,
            timeout=60,
        )
        if enc.returncode == 0:
            dump_path.unlink(missing_ok=True)
            return enc_path.name
    return dump_path.name


def run_sync(conn: Any) -> dict[str, Any]:
    """One-way sync window: exports masked patron JSON, pushes to cloud mirror if configured, and runs pg_dump."""
    now_iso = datetime.now(timezone.utc).astimezone().isoformat()
    sync_dir = _sketch_root() / "_sync"
    sync_dir.mkdir(parents=True, exist_ok=True)

    exported_patrons = 0
    cloud_pushed = 0
    backup_file: str | None = None
    try:
        smart_sync = get_sync_prefs(conn)["smart_sync"]
        records: list[dict[str, Any]] = []
        active_tokens: list[str] = []
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT client_id, public_token
                FROM client
                WHERE deleted_at IS NULL
                  AND anonymised_at IS NULL
                  AND public_token IS NOT NULL
                """
            )
            clients = cur.fetchall()
            for c in clients:
                cur.execute("SELECT get_patron_view(%s) AS view_data", (c["public_token"],))
                view = cur.fetchone()["view_data"]
                if view is not None:
                    if smart_sync and not (view.get("orders") or []):
                        continue
                    masked = mask_patron_view(view)
                    out_file = sync_dir / f"patron_{c['client_id']}.json"
                    out_file.write_text(json.dumps(masked, ensure_ascii=False), encoding="utf-8")
                    exported_patrons += 1
                    active_tokens.append(c["public_token"])
                    records.append({
                        "token": c["public_token"],
                        "client_id": int(c["client_id"]),
                        "payload": masked,
                    })

        if settings.patron_sync_url:
            cloud_pushed = _push_to_cloud(records, active_tokens)

        backup_file = _run_local_backup()

        state = {
            "last_synced_at": now_iso,
            "last_status": "ok",
            "last_error": None,
            "exported_patrons": exported_patrons,
            "cloud_pushed": cloud_pushed,
            "backup_file": backup_file,
        }
    except Exception as exc:
        state = {
            "last_synced_at": now_iso,
            "last_status": "error",
            "last_error": str(exc),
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
