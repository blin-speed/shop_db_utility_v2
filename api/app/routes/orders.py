import json
import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import require_operator
from app.db import get_conn, handle_pg_error
from app.order_codes import encode_order_id, resolve_order_id
from app.schemas import OrderCancelIn, OrderCreateIn

router = APIRouter(prefix="/api/orders", tags=["orders"])


@router.get("", dependencies=[Depends(require_operator)])
def list_orders(
    due: str | None = Query(default=None),
    client_id: int | None = Query(default=None),
    completed: bool | None = Query(default=None),
    ready: bool | None = Query(default=None),
    cancelled: bool | None = Query(default=None),
):
    conditions = ["o.deleted_at IS NULL"]
    params: list = []

    if client_id is not None:
        conditions.append("o.client_id = %s")
        params.append(client_id)

    if cancelled is True:
        conditions.append("o.status = 'Cancelled'")
    elif completed is True:
        conditions.append("o.status = 'Delivered'")
    elif completed is False:
        conditions.append("o.status = 'Active'")

    if ready is True:
        conditions.append(
            """
            EXISTS (
              SELECT 1 FROM garment g_r
              WHERE g_r.order_id = o.order_id
                AND g_r.deleted_at IS NULL
                AND g_r.first_delivered_at IS NULL
                AND g_r.status IN ('Trial', 'Ready')
            )
            """
        )

    if due == "today":
        conditions.append(
            """
            ond.next_due IS NOT NULL
            AND (ond.next_due AT TIME ZONE 'Asia/Kolkata')::date
             <= (now() AT TIME ZONE 'Asia/Kolkata')::date
            """
        )
    elif due == "week":
        conditions.append(
            """
            ond.next_due IS NOT NULL
            AND (ond.next_due AT TIME ZONE 'Asia/Kolkata')::date
             <= (
               (now() AT TIME ZONE 'Asia/Kolkata')::date
               + (6 - extract(dow FROM (now() AT TIME ZONE 'Asia/Kolkata')::date)::int)
             )
            """
        )
    elif due == "month":
        conditions.append(
            """
            ond.next_due IS NOT NULL
            AND (ond.next_due AT TIME ZONE 'Asia/Kolkata')::date
             <= ((now() AT TIME ZONE 'Asia/Kolkata')::date + 30)
            """
        )

    where_sql = " AND ".join(conditions)
    sql = f"""
        SELECT
          o.order_id,
          o.client_id,
          c.client_name,
          o.order_date,
          o.status,
          count(g.garment_id) FILTER (WHERE g.status <> 'Cancelled')::int AS garment_count,
          count(g.garment_id) FILTER (
            WHERE g.first_delivered_at IS NULL AND g.status IN ('Trial', 'Ready')
          )::int AS ready_count,
          count(g.garment_id) FILTER (
            WHERE g.first_delivered_at IS NOT NULL AND g.status NOT IN ('Delivered', 'Cancelled')
          )::int AS rework_count,
          ond.next_due,
          oa.total_cost::float8 AS total_cost,
          greatest(coalesce(sum(g.garment_cost) FILTER (WHERE g.status <> 'Cancelled'), 0) - o.discount, 0)::float8 AS priced_subtotal,
          coalesce(oa.paid, 0)::float8 AS paid,
          oa.due::float8 AS due,
          coalesce(oa.price_pending, false) AS price_pending
        FROM orders o
        JOIN client c ON c.client_id = o.client_id
        LEFT JOIN order_next_due ond ON ond.order_id = o.order_id
        LEFT JOIN order_allocation oa ON oa.order_id = o.order_id
        LEFT JOIN garment g ON g.order_id = o.order_id AND g.deleted_at IS NULL
        WHERE {where_sql}
        GROUP BY o.order_id, c.client_name, ond.next_due, oa.total_cost, oa.paid, oa.due, oa.price_pending
        ORDER BY ond.next_due ASC NULLS LAST, o.order_date DESC, o.order_id DESC
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for row in rows:
                row["order_code"] = encode_order_id(row["order_id"])
            return rows


@router.get("/{id_or_code}", dependencies=[Depends(require_operator)])
def get_order(id_or_code: str):
    with get_conn() as conn:
        order_id = resolve_order_id(conn, id_or_code)
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                  o.order_id,
                  o.client_id,
                  c.client_name,
                  c.phone_no AS client_phone_no,
                  c.public_token AS client_public_token,
                  o.order_date,
                  o.delivery_date,
                  o.status,
                  o.discount::float8 AS discount,
                  o.final_total::float8 AS final_total,
                  o.notes,
                  oa.total_cost::float8 AS total_cost,
                  coalesce(oa.paid, 0)::float8 AS paid,
                  oa.due::float8 AS due,
                  coalesce(oa.price_pending, false) AS price_pending,
                  coalesce((
                    SELECT sum(p.amount)
                    FROM payment p
                    WHERE p.order_id = o.order_id AND p.type = 'Advance' AND p.deleted_at IS NULL
                  ), 0)::float8 AS advance
                FROM orders o
                JOIN client c ON c.client_id = o.client_id
                LEFT JOIN order_allocation oa ON oa.order_id = o.order_id
                WHERE o.order_id = %s AND o.deleted_at IS NULL
                """,
                (order_id,),
            )
            order = cur.fetchone()
            if not order:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "detail": "Could not find that order."},
                )

            cur.execute(
                """
                SELECT
                  g.garment_id,
                  g.order_id,
                  g.garment_type_id,
                  gt.name AS garment_type_name,
                  g.work_type,
                  g.due_date,
                  g.garment_cost::float8 AS garment_cost,
                  g.status,
                  g.first_delivered_at,
                  g.measurements,
                  g.details,
                  g.sketches,
                  g.created_at,
                  g.updated_at
                FROM garment g
                JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
                WHERE g.order_id = %s AND g.deleted_at IS NULL
                ORDER BY g.garment_id ASC
                """,
                (order_id,),
            )
            garments = cur.fetchall()
            priced_sum = sum(
                g["garment_cost"] for g in garments if g["status"] != "Cancelled" and g["garment_cost"] is not None
            )
            order["priced_subtotal"] = max(priced_sum - order["discount"], 0.0)
            order["rework_count"] = sum(
                1
                for g in garments
                if g["first_delivered_at"] is not None and g["status"] not in ("Delivered", "Cancelled")
            )
            order["order_code"] = encode_order_id(order["order_id"])
            order["garments"] = garments
            return order


@router.post("", dependencies=[Depends(require_operator)])
def create_order(body: OrderCreateIn):
    if body.client_id is None and body.new_client is None:
        raise HTTPException(
            status_code=400,
            detail={"code": "CLIENT_REQUIRED", "detail": "Select or create a customer first."},
        )
    garments_payload = [
        {
            "garment_type_id": g.garment_type_id,
            "work_type": g.work_type,
            "due_date": g.due_date,
            "cost": str(g.cost) if g.cost is not None else None,
            "measurements": g.measurements,
            "details": g.details,
            **({"sketches": g.sketches} if g.sketches is not None else {}),
        }
        for g in body.garments
    ]
    new_client_payload = body.new_client.model_dump() if body.new_client else None
    advance_payload = (
        {
            "amount": body.advance.amount,
            "method": body.advance.method,
            "date": body.advance.date,
            "notes": body.advance.notes,
            "request_id": str(body.advance.request_id),
        }
        if body.advance
        else None
    )
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT create_order(
                          %s, %s::jsonb, %s::timestamptz, %s::numeric,
                          %s, %s::jsonb, %s::jsonb, %s::uuid
                        ) AS order_id
                        """,
                        (
                            body.client_id,
                            json.dumps(new_client_payload) if new_client_payload else None,
                            body.order_date,
                            body.discount,
                            body.notes,
                            json.dumps(garments_payload),
                            json.dumps(advance_payload) if advance_payload else None,
                            str(body.request_id),
                        ),
                    )
                    order_id = cur.fetchone()["order_id"]
                    cur.execute(
                        """
                        SELECT o.order_id, o.client_id, c.client_name, c.public_token, c.phone_no
                        FROM orders o
                        JOIN client c ON c.client_id = o.client_id
                        WHERE o.order_id = %s
                        """,
                        (order_id,),
                    )
                    res = cur.fetchone()
                    res["order_code"] = encode_order_id(res["order_id"])
                    return res
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.post("/{id_or_code}/cancel", dependencies=[Depends(require_operator)])
def cancel_order(id_or_code: str, body: OrderCancelIn):
    try:
        with get_conn() as conn:
            order_id = resolve_order_id(conn, id_or_code)
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT client_id, status FROM orders WHERE order_id = %s AND deleted_at IS NULL",
                        (order_id,),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise HTTPException(
                            status_code=404,
                            detail={"code": "NOT_FOUND", "detail": "Could not find that order."},
                        )
                    if row["status"] == "Cancelled":
                        raise HTTPException(
                            status_code=409,
                            detail="Order is already cancelled.",
                        )
                    client_id = row["client_id"]
                    cur.execute("SELECT cancel_order(%s, %s)", (order_id, body.note))
                    refund_id = None
                    if body.refund is not None:
                        cur.execute(
                            """
                            SELECT record_refund(
                              %s, %s, NULL, %s::numeric, %s, %s::timestamptz, %s, %s::uuid
                            ) AS payment_id
                            """,
                            (
                                client_id,
                                order_id,
                                body.refund.amount,
                                body.refund.method,
                                body.refund.date,
                                body.refund.notes,
                                str(body.refund.request_id),
                            ),
                        )
                        refund_id = cur.fetchone()["payment_id"]
        return {"ok": True, "order_id": order_id, "refund_payment_id": refund_id}
    except psycopg.Error as err:
        raise handle_pg_error(err)
