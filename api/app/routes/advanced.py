import json
from pathlib import Path
import shutil
from typing import Literal
from urllib.parse import urlparse
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from app.auth import require_operator
from app.config import settings
from app.db import get_conn
from app.storage import _sketch_root
from app.sync import fetch_neon_status, get_sync_prefs, run_neon_action

router = APIRouter(prefix="/api", tags=["advanced"])


class ShopSettingsIn(BaseModel):
    name: str
    phone: str = ""


class NeonActionIn(BaseModel):
    action: Literal["prune_empty", "vacuum", "purge_all", "revoke_client"]
    client_id: int | None = None


class NeonSettingsIn(BaseModel):
    smart_sync: bool


@router.get("/advanced/change-log", dependencies=[Depends(require_operator)])
def get_change_log(
    entity: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    with get_conn() as conn:
        with conn.cursor() as cur:
            if entity:
                cur.execute(
                    """
                    SELECT change_id, entity, entity_id, field, old_value, new_value, at
                    FROM change_log
                    WHERE entity = %s
                    ORDER BY at DESC, change_id DESC
                    LIMIT %s OFFSET %s
                    """,
                    (entity, limit, offset),
                )
            else:
                cur.execute(
                    """
                    SELECT change_id, entity, entity_id, field, old_value, new_value, at
                    FROM change_log
                    ORDER BY at DESC, change_id DESC
                    LIMIT %s OFFSET %s
                    """,
                    (limit, offset),
                )
            return cur.fetchall()


@router.get("/advanced/db-size", dependencies=[Depends(require_operator)])
def get_db_size():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT pg_database_size(current_database()) AS bytes")
            row = cur.fetchone()
            return {"bytes": int(row["bytes"])}


@router.get("/settings", dependencies=[Depends(require_operator)])
def get_settings():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT value FROM shop_setting WHERE key = 'shop_contact'")
            row = cur.fetchone()
            if row and isinstance(row["value"], dict):
                return row["value"]
    return {"name": "Your shop name", "phone": ""}


@router.patch("/settings", dependencies=[Depends(require_operator)])
def update_settings(body: ShopSettingsIn):
    payload = {"name": body.name.strip() or "Your shop name", "phone": body.phone.strip()}
    with get_conn() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO shop_setting (key, value)
                    VALUES ('shop_contact', %s::jsonb)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
                    RETURNING value
                    """,
                    (json.dumps(payload),),
                )
                return cur.fetchone()["value"]


@router.post("/advanced/clean-cache", dependencies=[Depends(require_operator)])
def clean_cache():
    """Safely remove transient sync snapshots and old backups (keeps 3 newest backups and all sketches)."""
    root = _sketch_root()
    freed_bytes = 0
    deleted_sync = 0
    deleted_backups = 0

    sync_dir = root / "_sync"
    if sync_dir.is_dir():
        for f in sync_dir.glob("*.json"):
            freed_bytes += f.stat().st_size
            f.unlink(missing_ok=True)
            deleted_sync += 1

    backup_dir = root / "_backups"
    if backup_dir.is_dir():
        dumps = sorted(backup_dir.glob("*.dump*"), key=lambda p: p.stat().st_mtime, reverse=True)
        for old in dumps[3:]:
            freed_bytes += old.stat().st_size
            old.unlink(missing_ok=True)
            deleted_backups += 1

    pytest_cache = Path(__file__).resolve().parents[2] / ".pytest_cache"
    if pytest_cache.is_dir():
        shutil.rmtree(pytest_cache, ignore_errors=True)

    return {
        "deleted_sync_files": deleted_sync,
        "deleted_old_backups": deleted_backups,
        "freed_bytes": freed_bytes,
    }


def _patron_public_base() -> str:
    url = (settings.patron_sync_url or "").strip()
    if url.startswith(("http://", "https://")):
        p = urlparse(url)
        return f"{p.scheme}://{p.netloc}"
    return ""


@router.get("/advanced/neon-status", dependencies=[Depends(require_operator)])
def get_neon_status():
    with get_conn() as conn:
        prefs = get_sync_prefs(conn)
    try:
        status = fetch_neon_status()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach Neon mirror: {exc}") from exc
    return {**status, "smart_sync": prefs["smart_sync"], "patron_base_url": _patron_public_base()}


@router.post("/advanced/neon-action", dependencies=[Depends(require_operator)])
def post_neon_action(body: NeonActionIn):
    if body.action == "revoke_client" and body.client_id is None:
        raise HTTPException(status_code=400, detail="client_id is required")
    try:
        return run_neon_action(body.action, body.client_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Neon action failed: {exc}") from exc


@router.patch("/advanced/neon-settings", dependencies=[Depends(require_operator)])
def patch_neon_settings(body: NeonSettingsIn):
    payload = {"smart_sync": bool(body.smart_sync)}
    with get_conn() as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO shop_setting (key, value)
                    VALUES ('sync_prefs', %s::jsonb)
                    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
                    RETURNING value
                    """,
                    (json.dumps(payload),),
                )
                return cur.fetchone()["value"]
