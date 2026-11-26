import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import require_operator, require_reauth
from app.db import get_conn, handle_pg_error
from app.order_codes import encode_order_id
from app.schemas import PaymentCreateIn, RefundCreateIn, RevokeIn

router = APIRouter(prefix="/api/payments", tags=["payments"])


@router.get("", dependencies=[Depends(require_operator)])
def list_payments(
    client_id: int | None = Query(default=None),
    from_date: str | None = Query(default=None, alias="from"),
    to_date: str | None = Query(default=None, alias="to"),
    method: str | None = Query(default=None),
    include_deleted: bool = Query(default=True),
):
    conditions = ["1=1"]
    params: list = []

    if client_id is not None:
        conditions.append("p.client_id = %s")
        params.append(client_id)
    if from_date:
        conditions.append("(p.date AT TIME ZONE 'Asia/Kolkata')::date >= %s::date")
        params.append(from_date)
    if to_date:
        conditions.append("(p.date AT TIME ZONE 'Asia/Kolkata')::date <= %s::date")
        params.append(to_date)
    if method:
        conditions.append("p.method = %s")
        params.append(method)
    if not include_deleted:
        conditions.append("p.deleted_at IS NULL")

    where_sql = " AND ".join(conditions)
    sql = f"""
        SELECT
          p.payment_id,
          p.client_id,
          c.client_name,
          p.order_id,
          p.type,
          p.amount::float8 AS amount,
          p.refund_of_payment_id,
          p.date,
          p.method,
          p.notes,
          p.created_at,
          p.deleted_at,
          p.deleted_reason
        FROM payment p
        JOIN client c ON c.client_id = p.client_id
        WHERE {where_sql}
        ORDER BY p.date DESC, p.payment_id DESC
    """
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()
            for row in rows:
                row["order_code"] = encode_order_id(row["order_id"]) if row["order_id"] else None
            return rows


@router.post("", dependencies=[Depends(require_operator)])
def create_payment(body: PaymentCreateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT record_payment(
                          %s, %s::numeric, %s, %s, %s::timestamptz, %s, %s::uuid
                        ) AS payment_id
                        """,
                        (
                            body.client_id,
                            body.amount,
                            body.order_id,
                            body.method,
                            body.date,
                            body.notes,
                            str(body.request_id),
                        ),
                    )
                    return {"payment_id": cur.fetchone()["payment_id"]}
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.post("/refund", dependencies=[Depends(require_operator)])
def create_refund(body: RefundCreateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT record_refund(
                          %s, %s, %s, %s::numeric, %s, %s::timestamptz, %s, %s::uuid
                        ) AS payment_id
                        """,
                        (
                            body.client_id,
                            body.order_id,
                            body.refund_of_payment_id,
                            body.amount,
                            body.method,
                            body.date,
                            body.notes,
                            str(body.request_id),
                        ),
                    )
                    return {"payment_id": cur.fetchone()["payment_id"]}
    except psycopg.Error as err:
        raise handle_pg_error(err)


def _client_money_snapshot(conn, client_id: int) -> dict:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
              coalesce(cb.balance, 0)::float8 AS balance,
              coalesce(cc.credit, 0)::float8 AS credit,
              coalesce((SELECT sum(due) FROM order_allocation WHERE client_id = %s), 0)::float8 AS total_due
            FROM client c
            LEFT JOIN client_balance cb ON cb.client_id = c.client_id
            LEFT JOIN client_credit cc ON cc.client_id = c.client_id
            WHERE c.client_id = %s
            """,
            (client_id, client_id),
        )
        return cur.fetchone()


@router.post("/{payment_id}/revoke-preview", dependencies=[Depends(require_operator)])
def revoke_preview(payment_id: int):
    with get_conn() as conn:
        prev_autocommit = conn.autocommit
        conn.autocommit = False
        try:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT payment_id, client_id, amount::float8 AS amount, type FROM payment WHERE payment_id = %s",
                    (payment_id,),
                )
                pay = cur.fetchone()
                if not pay:
                    raise HTTPException(
                        status_code=404,
                        detail={"code": "NOT_FOUND", "detail": "Could not find that payment."},
                    )
                before = _client_money_snapshot(conn, pay["client_id"])
                cur.execute("SELECT revoke_payment(%s, 'preview')", (payment_id,))
                after = _client_money_snapshot(conn, pay["client_id"])
                return {
                    "payment_id": payment_id,
                    "client_id": pay["client_id"],
                    "amount": pay["amount"],
                    "type": pay["type"],
                    "before": before,
                    "after": after,
                }
        except psycopg.Error as err:
            raise handle_pg_error(err)
        finally:
            conn.rollback()
            conn.autocommit = prev_autocommit


@router.post("/{payment_id}/revoke", dependencies=[Depends(require_reauth)])
def revoke_payment(payment_id: int, body: RevokeIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT revoke_payment(%s, %s)", (payment_id, body.reason))
        return {"ok": True}
    except psycopg.Error as err:
        raise handle_pg_error(err)
