from fastapi import APIRouter, Depends

from app.auth import require_operator
from app.db import get_conn
from app.order_codes import encode_order_id
from app.sync import get_sync_state, run_sync

router = APIRouter(prefix="/api", tags=["home"])


@router.get("/home")
def get_home(_session: dict = Depends(require_operator)):
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT count(*) AS cnt
                FROM orders
                WHERE deleted_at IS NULL AND status = 'Active'
                """
            )
            active_orders = int(cur.fetchone()["cnt"])

            cur.execute(
                """
                SELECT c.client_name, o.order_id
                FROM orders o
                JOIN client c ON c.client_id = o.client_id
                WHERE o.deleted_at IS NULL AND o.status = 'Active'
                ORDER BY o.order_date DESC, o.order_id DESC
                LIMIT 1
                """
            )
            active_row = cur.fetchone()
            active_snippet = (
                f"{active_row['client_name']} · {encode_order_id(active_row['order_id'])}"
                if active_row
                else "No active orders"
            )

            cur.execute(
                """
                SELECT
                  count(*) FILTER (
                    WHERE (g.due_date AT TIME ZONE 'Asia/Kolkata')::date
                       <= (now() AT TIME ZONE 'Asia/Kolkata')::date
                  ) AS due_today,
                  count(*) FILTER (
                    WHERE (g.due_date AT TIME ZONE 'Asia/Kolkata')::date
                        < (now() AT TIME ZONE 'Asia/Kolkata')::date
                  ) AS overdue
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                WHERE g.deleted_at IS NULL
                  AND o.deleted_at IS NULL
                  AND g.first_delivered_at IS NULL
                  AND g.status <> 'Cancelled'
                  AND g.due_date IS NOT NULL
                """
            )
            due_counts = cur.fetchone()
            due_today = int(due_counts["due_today"])
            overdue = int(due_counts["overdue"])

            cur.execute(
                """
                SELECT c.client_name, gt.name AS type_name, g.details
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                JOIN client c ON c.client_id = o.client_id
                JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
                WHERE g.deleted_at IS NULL
                  AND o.deleted_at IS NULL
                  AND g.first_delivered_at IS NULL
                  AND g.status <> 'Cancelled'
                  AND g.due_date IS NOT NULL
                  AND (g.due_date AT TIME ZONE 'Asia/Kolkata')::date
                   <= (now() AT TIME ZONE 'Asia/Kolkata')::date
                ORDER BY g.due_date ASC
                LIMIT 1
                """
            )
            due_row = cur.fetchone()
            due_snippet = (
                f"{due_row['client_name']} · {due_row['details'] or due_row['type_name']}"
                if due_row
                else "Nothing due today"
            )

            cur.execute(
                """
                SELECT count(*) AS cnt
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                WHERE g.deleted_at IS NULL
                  AND o.deleted_at IS NULL
                  AND g.first_delivered_at IS NULL
                  AND g.status IN ('Trial', 'Ready')
                """
            )
            ready_garments = int(cur.fetchone()["cnt"])

            cur.execute(
                """
                SELECT DISTINCT c.client_name
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                JOIN client c ON c.client_id = o.client_id
                WHERE g.deleted_at IS NULL
                  AND o.deleted_at IS NULL
                  AND g.first_delivered_at IS NULL
                  AND g.status IN ('Trial', 'Ready')
                LIMIT 2
                """
            )
            ready_names = [r["client_name"] for r in cur.fetchall()]
            ready_snippet = ", ".join(ready_names) if ready_names else "None ready yet"

            cur.execute(
                """
                WITH ready_c AS (
                  SELECT o.client_id, count(*) AS ready_cnt
                  FROM garment g
                  JOIN orders o ON o.order_id = g.order_id
                  WHERE g.deleted_at IS NULL AND o.deleted_at IS NULL
                    AND g.first_delivered_at IS NULL AND g.status IN ('Trial', 'Ready')
                  GROUP BY o.client_id
                ),
                due_c AS (
                  SELECT client_id, coalesce(sum(due), 0) AS total_due
                  FROM order_allocation
                  GROUP BY client_id
                )
                SELECT c.client_id, c.client_name, coalesce(d.total_due, 0) AS total_due
                FROM client c
                LEFT JOIN ready_c r ON r.client_id = c.client_id
                LEFT JOIN due_c d ON d.client_id = c.client_id
                WHERE c.deleted_at IS NULL
                  AND (coalesce(r.ready_cnt, 0) > 0 OR coalesce(d.total_due, 0) > 0)
                ORDER BY coalesce(d.total_due, 0) DESC, c.client_name ASC
                """
            )
            waiting_rows = cur.fetchall()
            clients_waiting = len(waiting_rows)
            if waiting_rows:
                top = waiting_rows[0]
                due_val = int(round(float(top["total_due"])))
                waiting_snippet = (
                    f"{top['client_name']} · ₹{due_val:,} due"
                    if due_val > 0
                    else f"{top['client_name']} · Ready for pickup"
                )
            else:
                waiting_snippet = "All caught up"

            cur.execute("SELECT count(*) AS cnt FROM client WHERE deleted_at IS NULL")
            total_clients = int(cur.fetchone()["cnt"])

            cur.execute("SELECT count(*) AS cnt FROM garment_type WHERE deleted_at IS NULL")
            total_garment_types = int(cur.fetchone()["cnt"])

        sync_state = get_sync_state(conn)

    return {
        "active_orders": active_orders,
        "active_snippet": active_snippet,
        "due_today": due_today,
        "overdue": overdue,
        "due_snippet": due_snippet,
        "ready_garments": ready_garments,
        "ready_snippet": ready_snippet,
        "clients_waiting": clients_waiting,
        "waiting_snippet": waiting_snippet,
        "total_clients": total_clients,
        "total_garment_types": total_garment_types,
        "last_synced_at": sync_state.get("last_synced_at"),
    }


@router.get("/sync/status")
def sync_status(_session: dict = Depends(require_operator)):
    with get_conn() as conn:
        return get_sync_state(conn)


@router.post("/sync/run")
def sync_run(_session: dict = Depends(require_operator)):
    with get_conn() as conn:
        return run_sync(conn)
