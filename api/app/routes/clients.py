import psycopg
from fastapi import APIRouter, Depends, HTTPException, Query

from app.auth import require_operator, require_reauth
from app.db import get_conn, handle_pg_error
from app.order_codes import encode_order_id
from app.routes.patron import clear_patron_cache
from app.schemas import ClientCreateIn, ClientUpdateIn
from app.sync import revoke_patron_mirror_client

router = APIRouter(prefix="/api/clients", tags=["clients"])


@router.get("", dependencies=[Depends(require_operator)])
def list_clients(
    q: str = Query(default=""),
    include_anonymised: bool = Query(default=True),
):
    term = q.strip()
    like = f"%{term}%"
    anon_clause = "" if include_anonymised else "AND c.anonymised_at IS NULL"
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH dues AS MATERIALIZED (
                  SELECT client_id, coalesce(sum(due), 0) AS total_due
                  FROM order_allocation
                  GROUP BY client_id
                ),
                last_ord AS MATERIALIZED (
                  SELECT client_id, max(order_date) AS last_order_date
                  FROM orders
                  WHERE deleted_at IS NULL
                  GROUP BY client_id
                ),
                cred AS MATERIALIZED (
                  SELECT client_id, credit FROM client_credit
                )
                SELECT
                  c.client_id,
                  c.client_name,
                  c.phone_no,
                  c.address,
                  c.anonymised_at,
                  0::float8 AS balance,
                  0::float8 AS advances_on_active,
                  coalesce(cc.credit, 0)::float8 AS credit,
                  coalesce(d.total_due, 0)::float8 AS total_due,
                  lo.last_order_date
                FROM client c
                LEFT JOIN cred cc ON cc.client_id = c.client_id
                LEFT JOIN dues d ON d.client_id = c.client_id
                LEFT JOIN last_ord lo ON lo.client_id = c.client_id
                WHERE c.deleted_at IS NULL
                  """
                + anon_clause
                + """
                  AND (
                    %s = ''
                    OR c.client_name ILIKE %s
                    OR coalesce(c.phone_no, '') ILIKE %s
                  )
                ORDER BY c.client_name ASC, c.client_id ASC
                """,
                (term, like, like),
            )
            return cur.fetchall()


@router.get("/check", dependencies=[Depends(require_operator)])
def check_duplicate_client(
    name: str = Query(default=""),
    phone: str = Query(default=""),
):
    clean_phone = phone.strip()
    clean_name = name.strip()
    phone_match = None
    name_matches: list[dict] = []

    with get_conn() as conn:
        with conn.cursor() as cur:
            if clean_phone:
                cur.execute(
                    """
                    SELECT client_id, client_name
                    FROM client
                    WHERE deleted_at IS NULL AND phone_no = %s
                    LIMIT 1
                    """,
                    (clean_phone,),
                )
                phone_match = cur.fetchone()

            if len(clean_name) >= 2:
                cur.execute(
                    """
                    SELECT client_id, client_name, phone_no
                    FROM client
                    WHERE deleted_at IS NULL AND client_name ILIKE %s
                    ORDER BY client_name ASC
                    LIMIT 5
                    """,
                    (f"%{clean_name}%",),
                )
                name_matches = cur.fetchall()

    return {"phone_match": phone_match, "name_matches": name_matches}


@router.get("/{client_id}", dependencies=[Depends(require_operator)])
def get_client(client_id: int):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                WITH dues AS (
                  SELECT client_id, coalesce(sum(due), 0) AS total_due
                  FROM order_allocation
                  WHERE client_id = %s
                  GROUP BY client_id
                )
                SELECT
                  c.client_id,
                  c.client_name,
                  c.phone_no,
                  c.address,
                  c.notes,
                  c.public_token,
                  c.public_token_rotated_at,
                  c.last_viewed_at,
                  c.anonymised_at,
                  c.created_at,
                  coalesce(cb.balance, 0)::float8 AS balance,
                  coalesce(cb.advances_on_active, 0)::float8 AS advances_on_active,
                  coalesce(cc.credit, 0)::float8 AS credit,
                  coalesce(d.total_due, 0)::float8 AS total_due
                FROM client c
                LEFT JOIN client_balance cb ON cb.client_id = c.client_id
                LEFT JOIN client_credit cc ON cc.client_id = c.client_id
                LEFT JOIN dues d ON d.client_id = c.client_id
                WHERE c.client_id = %s AND c.deleted_at IS NULL
                """,
                (client_id, client_id),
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
                  o.discount::float8 AS discount,
                  oa.total_cost::float8 AS total_cost,
                  coalesce(oa.paid, 0)::float8 AS paid,
                  oa.due::float8 AS due,
                  coalesce(oa.price_pending, false) AS price_pending,
                  count(g.garment_id) FILTER (WHERE g.status <> 'Cancelled') AS garment_count
                FROM orders o
                LEFT JOIN order_allocation oa ON oa.order_id = o.order_id
                LEFT JOIN garment g ON g.order_id = o.order_id AND g.deleted_at IS NULL
                WHERE o.client_id = %s AND o.deleted_at IS NULL
                GROUP BY o.order_id, oa.total_cost, oa.paid, oa.due, oa.price_pending
                ORDER BY o.order_date DESC, o.order_id DESC
                """,
                (client_id,),
            )
            orders = cur.fetchall()
            for o in orders:
                o["order_code"] = encode_order_id(o["order_id"])
            client_row["orders"] = orders
            return client_row


@router.post("", dependencies=[Depends(require_operator)])
def create_client(body: ClientCreateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO client (client_name, phone_no, address, notes)
                        VALUES (%s, %s, %s, %s)
                        RETURNING client_id, client_name, phone_no, address, notes, created_at
                        """,
                        (
                            body.client_name.strip(),
                            body.phone_no.strip() if body.phone_no else None,
                            body.address.strip() if body.address else None,
                            body.notes.strip() if body.notes else None,
                        ),
                    )
                    return cur.fetchone()
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.patch("/{client_id}", dependencies=[Depends(require_operator)])
def update_client(client_id: int, body: ClientUpdateIn):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT client_id, client_name, phone_no, address, notes FROM client WHERE client_id = %s AND deleted_at IS NULL",
                        (client_id,),
                    )
                    existing = cur.fetchone()
                    if not existing:
                        raise HTTPException(
                            status_code=404,
                            detail={"code": "NOT_FOUND", "detail": "Could not find that customer."},
                        )
                    cur.execute(
                        """
                        UPDATE client
                        SET client_name = %s,
                            phone_no = %s,
                            address = %s,
                            notes = %s
                        WHERE client_id = %s AND deleted_at IS NULL
                        RETURNING client_id, client_name, phone_no, address, notes
                        """,
                        (
                            body.client_name.strip() if body.client_name is not None else existing["client_name"],
                            body.phone_no if body.phone_no is not None else existing["phone_no"],
                            body.address if body.address is not None else existing["address"],
                            body.notes if body.notes is not None else existing["notes"],
                            client_id,
                        ),
                    )
                    return cur.fetchone()
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.post("/{client_id}/rotate-token", dependencies=[Depends(require_reauth)])
def rotate_token(client_id: int):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT rotate_patron_token(%s) AS public_token", (client_id,))
                    row = cur.fetchone()
                    clear_patron_cache()
                    revoke_patron_mirror_client(client_id)
                    return {"public_token": row["public_token"]}
    except psycopg.Error as err:
        raise handle_pg_error(err)


@router.post("/{client_id}/anonymise", dependencies=[Depends(require_reauth)])
def anonymise(client_id: int):
    try:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT anonymise_client(%s)", (client_id,))
        clear_patron_cache()
        revoke_patron_mirror_client(client_id)
        return {"ok": True}
    except psycopg.Error as err:
        raise handle_pg_error(err)
