import json
from typing import Any

import psycopg
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from app.auth import require_operator
from app.db import get_conn, handle_pg_error

router = APIRouter(prefix="/api/garment-types", tags=["garment-types"])


class GarmentTypeCreateIn(BaseModel):
    name: str = Field(min_length=1)
    measurement_fields: list[dict[str, Any]] = Field(default_factory=list)


class GarmentTypeUpdateIn(BaseModel):
    name: str | None = None
    measurement_fields: list[dict[str, Any]] | None = None
    deleted: bool | None = None


@router.get("", dependencies=[Depends(require_operator)])
def list_garment_types():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT garment_type_id, name, measurement_fields, created_at, updated_at
                FROM garment_type
                WHERE deleted_at IS NULL
                ORDER BY garment_type_id ASC
                """
            )
            return cur.fetchall()


@router.post("", dependencies=[Depends(require_operator)])
def create_garment_type(body: GarmentTypeCreateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO garment_type (name, measurement_fields)
                        VALUES (%s, %s::jsonb)
                        RETURNING garment_type_id, name, measurement_fields, created_at, updated_at
                        """,
                        (body.name.strip(), json.dumps(body.measurement_fields)),
                    )
                    return cur.fetchone()
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.patch("/{type_id}", dependencies=[Depends(require_operator)])
def update_garment_type(type_id: int, body: GarmentTypeUpdateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT garment_type_id, name, measurement_fields FROM garment_type WHERE garment_type_id = %s AND deleted_at IS NULL",
                        (type_id,),
                    )
                    existing = cur.fetchone()
                    if not existing:
                        raise HTTPException(
                            status_code=404,
                            detail={"code": "NOT_FOUND", "detail": "Garment type not found."},
                        )

                    if body.deleted is True:
                        cur.execute(
                            "UPDATE garment_type SET deleted_at = now() WHERE garment_type_id = %s RETURNING garment_type_id",
                            (type_id,),
                        )
                        return {"ok": True, "garment_type_id": type_id}

                    new_name = body.name.strip() if body.name is not None else existing["name"]
                    new_fields = (
                        json.dumps(body.measurement_fields)
                        if body.measurement_fields is not None
                        else json.dumps(existing["measurement_fields"])
                    )
                    cur.execute(
                        """
                        UPDATE garment_type
                        SET name = %s, measurement_fields = %s::jsonb
                        WHERE garment_type_id = %s AND deleted_at IS NULL
                        RETURNING garment_type_id, name, measurement_fields, created_at, updated_at
                        """,
                        (new_name, new_fields, type_id),
                    )
                    return cur.fetchone()
    except psycopg.Error as err:
        raise handle_pg_error(err)
