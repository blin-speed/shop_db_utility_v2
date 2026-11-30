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
from app.sync import (
    _run_local_backup,
    db_has_existing_data,
    fetch_neon_status,
    get_sync_prefs,
    list_backups,
    prune_old_backups,
    restore_backup,
    run_neon_action,
)

router = APIRouter(prefix="/api", tags=["advanced"])


class ShopSettingsIn(BaseModel):
    name: str
    phone: str = ""


class NeonActionIn(BaseModel):
    action: Literal["prune_empty", "vacuum", "purge_all", "revoke_client"]
    client_id: int | None = None


class NeonSettingsIn(BaseModel):
    smart_sync: bool


class BackupRestoreIn(BaseModel):
    filename: str
    confirm_overwrite: bool = False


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


@router.get("/advanced/backups", dependencies=[Depends(require_operator)])
def get_backups():
    data = list_backups()
    with get_conn() as conn:
        has_data = db_has_existing_data(conn)
    return {**data, "has_existing_data": has_data}


@router.post("/advanced/backups/create", dependencies=[Depends(require_operator)])
def create_backup_now():
    filename = _run_local_backup(force=True)
    if not filename:
        raise HTTPException(status_code=500, detail="Could not create backup (is pg_dump available?).")
    prune_old_backups(90)
    return {"ok": True, "filename": filename}


@router.post("/advanced/backups/prune", dependencies=[Depends(require_operator)])
def prune_backups_now():
    return prune_old_backups(90)


@router.post("/advanced/backups/restore", dependencies=[Depends(require_operator)])
def restore_backup_now(body: BackupRestoreIn):
    with get_conn() as conn:
        has_data = db_has_existing_data(conn)
    if has_data and not body.confirm_overwrite:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "OVERWRITE_REQUIRED",
                "detail": "Database already contains records. Confirm overwrite to restore.",
            },
        )
    try:
        return restore_backup(body.filename)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Restore failed: {exc}") from exc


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

    pruned = prune_old_backups(90)
    deleted_backups = pruned["deleted"]
    freed_bytes += pruned["freed_bytes"]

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


@router.get("/advanced/backups", dependencies=[Depends(require_operator)])
def get_backups():
    data = list_backups()
    with get_conn() as conn:
        has_data = db_has_existing_data(conn)
    return {**data, "has_existing_data": has_data}


@router.post("/advanced/backups/create", dependencies=[Depends(require_operator)])
def create_backup_now():
    filename = _run_local_backup(force=True)
    if not filename:
        raise HTTPException(status_code=500, detail="Could not create backup (is pg_dump available?).")
    prune_old_backups(90)
    return {"ok": True, "filename": filename}


@router.post("/advanced/backups/prune", dependencies=[Depends(require_operator)])
def prune_backups_now():
    return prune_old_backups(90)


@router.post("/advanced/backups/restore", dependencies=[Depends(require_operator)])
def restore_backup_now(body: BackupRestoreIn):
    with get_conn() as conn:
        has_data = db_has_existing_data(conn)
    if has_data and not body.confirm_overwrite:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "OVERWRITE_REQUIRED",
                "detail": "Database already contains records. Confirm overwrite to restore.",
            },
        )
    try:
        return restore_backup(body.filename)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Restore failed: {exc}") from exc
