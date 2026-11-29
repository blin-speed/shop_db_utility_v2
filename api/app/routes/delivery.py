import json
import psycopg
from fastapi import APIRouter, Depends, HTTPException

from app.auth import require_operator
from app.db import get_conn, handle_pg_error
from app.order_codes import encode_order_id
from app.schemas import DeliveryConfirmIn, DeliveryPreviewIn

router = APIRouter(prefix="/api/delivery", tags=["delivery"])


def _fetch_client_delivery_state(conn, client_id: int) -> dict:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
              c.client_id,
              c.client_name,
              c.phone_no,
              coalesce(cb.balance, 0)::float8 AS balance,
              coalesce(cc.credit, 0)::float8 AS credit
            FROM client c
            LEFT JOIN client_balance cb ON cb.client_id = c.client_id
            LEFT JOIN client_credit cc ON cc.client_id = c.client_id
            WHERE c.client_id = %s AND c.deleted_at IS NULL
            """,
            (client_id,),
        )
        client_row = cur.fetchone()
        if not client_row:
            raise HTTPException(
                status_code=404,
                detail={"code": "NOT_FOUND", "detail": "Could not find that customer."},
            )

        cur.execute(
            """
            SELECT
              o.order_id,
              o.order_date,
              o.status,
              oa.total_cost::float8 AS total_cost,
              coalesce(oa.paid, 0)::float8 AS paid,
              oa.due::float8 AS due,
              coalesce(oa.price_pending, false) AS price_pending
            FROM orders o
            JOIN order_allocation oa ON oa.order_id = o.order_id
            WHERE o.client_id = %s
              AND o.deleted_at IS NULL
              AND o.status <> 'Cancelled'
              AND (o.status = 'Active' OR coalesce(oa.due, 0) > 0)
            ORDER BY o.order_date ASC, o.order_id ASC
            """,
            (client_id,),
        )
        orders = cur.fetchall()
        for o in orders:
            o["order_code"] = encode_order_id(o["order_id"])

        cur.execute(
            """
            SELECT
              g.garment_id,
              g.order_id,
              gt.name AS garment_type_name,
              g.work_type,
              g.status,
              g.garment_cost::float8 AS garment_cost,
              g.details,
              g.due_date,
              g.first_delivered_at
            FROM garment g
            JOIN orders o ON o.order_id = g.order_id
            JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
            WHERE o.client_id = %s
              AND o.deleted_at IS NULL
              AND o.status <> 'Cancelled'
              AND g.deleted_at IS NULL
              AND g.status IN ('Trial', 'Ready')
            ORDER BY g.order_id ASC, g.garment_id ASC
            """,
            (client_id,),
        )
        ready_garments = cur.fetchall()
        for rg in ready_garments:
            rg["order_code"] = encode_order_id(rg["order_id"])

        total_due = sum(o["due"] for o in orders if o["due"] is not None)
        return {
            **client_row,
            "total_due": total_due,
            "orders": orders,
            "ready_garments": ready_garments,
        }


@router.get("/candidates", dependencies=[Depends(require_operator)])
def delivery_candidates():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH ready_c AS MATERIALIZED (
                  SELECT o.client_id,
                         count(*)::int AS ready_count,
                         array_agg(DISTINCT o.order_id ORDER BY o.order_id) AS ready_order_ids
                  FROM garment g
                  JOIN orders o ON o.order_id = g.order_id
                  WHERE g.deleted_at IS NULL
                    AND o.deleted_at IS NULL
                    AND o.status <> 'Cancelled'
                    AND g.status IN ('Trial', 'Ready')
                  GROUP BY o.client_id
                ),
                due_c AS MATERIALIZED (
                  SELECT client_id, coalesce(sum(due), 0) AS total_due
                  FROM order_allocation
                  GROUP BY client_id
                )
                SELECT
                  c.client_id,
                  c.client_name,
                  c.phone_no,
                  coalesce(r.ready_count, 0)::int AS ready_count,
                  coalesce(r.ready_order_ids, '{}'::bigint[]) AS ready_order_ids,
                  coalesce(d.total_due, 0)::float8 AS total_due
                FROM client c
                LEFT JOIN ready_c r ON r.client_id = c.client_id
                LEFT JOIN due_c d ON d.client_id = c.client_id
                WHERE c.deleted_at IS NULL
                  AND (coalesce(r.ready_count, 0) > 0 OR coalesce(d.total_due, 0) > 0)
                ORDER BY coalesce(r.ready_count, 0) DESC, coalesce(d.total_due, 0) DESC, c.client_name ASC
                """
            )
            rows = cur.fetchall()
            for row in rows:
                ids = row.pop("ready_order_ids", []) or []
                row["ready_order_codes"] = [encode_order_id(oid) for oid in ids]
            return rows


@router.get("/{client_id}", dependencies=[Depends(require_operator)])
def get_delivery_client(client_id: int):
    with get_conn() as conn:
        return _fetch_client_delivery_state(conn, client_id)


@router.post("/preview", dependencies=[Depends(require_operator)])
def preview_delivery(body: DeliveryPreviewIn):
    with get_conn() as conn:
        prev_autocommit = conn.autocommit
        conn.autocommit = False
        try:
            with conn.cursor() as cur:
                if body.garment_prices:
                    for gid, price in body.garment_prices.items():
                        cur.execute(
                            "SELECT update_garment(%s, %s::jsonb)",
                            (int(gid), json.dumps({"garment_cost": price})),
                        )
                if body.payment and body.payment.amount > 0:
                    cur.execute(
                        "SELECT record_payment(%s, %s::numeric, %s, %s, NULL, NULL, NULL)",
                        (
                            body.client_id,
                            body.payment.amount,
                            body.payment.order_id,
                            body.payment.method,
                        ),
                    )
            state = _fetch_client_delivery_state(conn, body.client_id)
            return {
                "client_id": state["client_id"],
                "balance": state["balance"],
                "credit": state["credit"],
                "total_due": state["total_due"],
                "orders": state["orders"],
            }
        except psycopg.Error as err:
            raise handle_pg_error(err)
        finally:
            conn.rollback()
            conn.autocommit = prev_autocommit


@router.post("/confirm", dependencies=[Depends(require_operator)])
def confirm_delivery(body: DeliveryConfirmIn):
    payment_json = None
    if body.payment is not None:
        payment_json = {
            "amount": body.payment.amount,
            "method": body.payment.method,
            "date": body.payment.date,
            "notes": body.payment.notes,
            "order_id": body.payment.order_id,
            "request_id": str(body.payment.request_id),
        }

    try:
        with get_conn() as conn:
            if body.payment is not None:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT payment_id FROM payment WHERE client_request_id = %s",
                        (str(body.payment.request_id),),
                    )
                    existing_pay = cur.fetchone()
                    if existing_pay:
                        return {
                            "already_recorded": True,
                            "payment_id": existing_pay["payment_id"],
                            "orders": [],
                        }

            with conn.transaction():
                with conn.cursor() as cur:
                    if body.garment_prices:
                        for gid, price in body.garment_prices.items():
                            cur.execute(
                                "SELECT update_garment(%s, %s::jsonb)",
                                (int(gid), json.dumps({"garment_cost": price})),
                            )
                    cur.execute(
                        "SELECT record_handover(%s, %s::bigint[], %s::jsonb) AS res",
                        (
                            body.client_id,
                            body.garment_ids,
                            json.dumps(payment_json) if payment_json else None,
                        ),
                    )
                    res = cur.fetchone()["res"]
                    return {
                        "already_recorded": False,
                        "payment_id": res.get("payment_id"),
                        "orders": res.get("orders", []),
                    }
    except psycopg.errors.UniqueViolation:
        if body.payment is not None:
            with get_conn() as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT payment_id FROM payment WHERE client_request_id = %s",
                        (str(body.payment.request_id),),
                    )
                    row = cur.fetchone()
                    if row:
                        return {
                            "already_recorded": True,
                            "payment_id": row["payment_id"],
                            "orders": [],
                        }
        raise HTTPException(
            status_code=409,
            detail={"code": "DUPLICATE_REQUEST", "detail": "This handover was already recorded."},
        )
    except psycopg.Error as err:
        raise handle_pg_error(err)
