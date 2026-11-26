import json
from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel

from app.auth import require_operator
from app.db import get_conn

router = APIRouter(prefix="/api", tags=["advanced"])


class ShopSettingsIn(BaseModel):
    name: str
    phone: str = ""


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
