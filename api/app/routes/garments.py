import json
import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import require_operator
from app.db import get_conn, handle_pg_error
from app.order_codes import encode_order_id
from app.schemas import GarmentPatchIn, GarmentStatusIn

router = APIRouter(prefix="/api", tags=["garments"])


@router.get("/garments/{garment_id}", dependencies=[Depends(require_operator)])
def get_garment(garment_id: int):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                  g.garment_id,
                  g.order_id,
                  g.garment_type_id,
                  gt.name AS garment_type_name,
                  gt.measurement_fields AS garment_type_fields,
                  g.work_type,
                  g.due_date,
                  g.garment_cost::float8 AS garment_cost,
                  g.status,
                  g.first_delivered_at,
                  g.measurements,
                  g.details,
                  g.sketches,
                  g.created_at,
                  g.updated_at,
                  o.client_id,
                  c.client_name,
                  o.status AS order_status
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                JOIN client c ON c.client_id = o.client_id
                JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
                WHERE g.garment_id = %s AND g.deleted_at IS NULL AND o.deleted_at IS NULL
                """,
                (garment_id,),
            )
            row = cur.fetchone()
            if not row:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "detail": "Could not find that garment."},
                )

            cur.execute(
                """
                SELECT
                  g.garment_id,
                  g.garment_type_id,
                  gt.name AS garment_type_name,
                  g.work_type,
                  g.status,
                  g.details
                FROM garment g
                JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
                WHERE g.order_id = %s AND g.deleted_at IS NULL
                ORDER BY g.garment_id ASC
                """,
                (row["order_id"],),
            )
            siblings = cur.fetchall()

            return {
                **row,
                "order_code": encode_order_id(row["order_id"]),
                "garment_type": {
                    "garment_type_id": row["garment_type_id"],
                    "name": row["garment_type_name"],
                    "measurement_fields": row["garment_type_fields"],
                },
                "siblings": siblings,
            }


@router.get("/garments/{garment_id}/history", dependencies=[Depends(require_operator)])
def get_garment_history(garment_id: int):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT garment_id FROM garment WHERE garment_id = %s AND deleted_at IS NULL",
                (garment_id,),
            )
            if not cur.fetchone():
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "detail": "Could not find that garment."},
                )

            cur.execute(
                """
                SELECT log_id, garment_id, status, at, note
                FROM garment_status_log
                WHERE garment_id = %s
                ORDER BY at DESC, log_id DESC
                """,
                (garment_id,),
            )
            status_log = cur.fetchall()

            cur.execute(
                """
                SELECT change_id, entity, entity_id, field, old_value, new_value, at
                FROM change_log
                WHERE entity = 'garment' AND entity_id = %s
                ORDER BY at DESC, change_id DESC
                """,
                (garment_id,),
            )
            changes = cur.fetchall()
            return {"status_log": status_log, "changes": changes}


@router.patch("/garments/{garment_id}", dependencies=[Depends(require_operator)])
def patch_garment(garment_id: int, body: GarmentPatchIn):
    patch_dict = body.model_dump(exclude_unset=True)
    if "garment_cost" in patch_dict and patch_dict["garment_cost"] is None:
        patch_dict["garment_cost"] = ""
    if "due_date" in patch_dict and patch_dict["due_date"] is None:
        patch_dict["due_date"] = ""

    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT update_garment(%s, %s::jsonb)",
                        (garment_id, json.dumps(patch_dict)),
                    )
        return {"ok": True, "garment_id": garment_id}
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.post("/garments/status", dependencies=[Depends(require_operator)])
def set_garment_status(body: GarmentStatusIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT set_garment_status(%s::bigint[], %s, %s)",
                        (body.garment_ids, body.status, body.note),
                    )
        return {"ok": True}
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.get("/measurement-sets", dependencies=[Depends(require_operator)])
def list_measurement_sets(
    client_id: int | None = Query(default=None),
    garment_type_id: int = Query(...),
    scope: str = Query(default="client"),
    work_type: str | None = Query(default=None),
):
    conditions = [
        "g.deleted_at IS NULL",
        "o.deleted_at IS NULL",
        "g.status <> 'Cancelled'",
        "g.garment_type_id = %s",
    ]
    params: list = [garment_type_id]

    if scope == "client" and client_id is not None:
        conditions.append("o.client_id = %s")
        params.append(client_id)

    if work_type:
        conditions.append("g.work_type = %s")
        params.append(work_type)

    where_sql = " AND ".join(conditions)
    sql = f"""
        SELECT
          g.garment_id,
          g.order_id,
          o.client_id,
          c.client_name,
          o.order_date,
          g.work_type,
          g.details,
          g.measurements
        FROM garment g
        JOIN orders o ON o.order_id = g.order_id
        JOIN client c ON c.client_id = o.client_id
        WHERE {where_sql}
        ORDER BY o.order_date DESC, g.garment_id DESC
        LIMIT 30
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchall()
