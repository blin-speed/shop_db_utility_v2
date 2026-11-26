from fastapi import APIRouter, Depends, Query

from app.auth import require_operator
from app.db import get_conn

router = APIRouter(prefix="/api/stats", tags=["stats"])


def _period_clause(col: str, period: str) -> str:
    if period == "month":
        return f"({col} AT TIME ZONE 'Asia/Kolkata')::date >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date"
    if period == "year":
        return f"({col} AT TIME ZONE 'Asia/Kolkata')::date >= date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date"
    return "TRUE"


def _day_period_clause(day_col: str, period: str) -> str:
    if period == "month":
        return f"{day_col} >= date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date"
    if period == "year":
        return f"{day_col} >= date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date"
    return "TRUE"


@router.get("/overview", dependencies=[Depends(require_operator)])
def stats_overview(period: str = Query(default="month", pattern="^(month|year|all)$")):
    day_filter = _day_period_clause("day", period)
    p_filter = _period_clause("p.date", period)
    g_filter = _period_clause("g.first_delivered_at", period)
    o_filter = _period_clause("o.order_date", period)

    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                f"""
                SELECT day::text AS day, coalesce(sum(net_received), 0)::float8 AS value
                FROM stats_money_by_day
                WHERE {day_filter}
                GROUP BY day
                ORDER BY day ASC
                """
            )
            earnings_series = cur.fetchall()

            cur.execute(
                f"""
                SELECT day::text AS day, coalesce(sum(garments), 0)::int AS value
                FROM stats_garments_delivered_by_day
                WHERE {day_filter}
                GROUP BY day
                ORDER BY day ASC
                """
            )
            deliveries_series = cur.fetchall()

            cur.execute(
                f"""
                SELECT day::text AS day, coalesce(sum(orders), 0)::int AS value
                FROM stats_orders_by_day
                WHERE {day_filter}
                GROUP BY day
                ORDER BY day ASC
                """
            )
            orders_series = cur.fetchall()

            compare_series = None
            if period == "year":
                prior_clause = (
                    "day >= (date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date - interval '1 year') "
                    "AND day < date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date"
                )
                cur.execute(
                    f"""
                    SELECT day::text AS day, coalesce(sum(net_received), 0)::float8 AS value
                    FROM stats_money_by_day WHERE {prior_clause} GROUP BY day ORDER BY day ASC
                    """
                )
                c_earn = cur.fetchall()
                cur.execute(
                    f"""
                    SELECT day::text AS day, coalesce(sum(garments), 0)::int AS value
                    FROM stats_garments_delivered_by_day WHERE {prior_clause} GROUP BY day ORDER BY day ASC
                    """
                )
                c_del = cur.fetchall()
                cur.execute(
                    f"""
                    SELECT day::text AS day, coalesce(sum(orders), 0)::int AS value
                    FROM stats_orders_by_day WHERE {prior_clause} GROUP BY day ORDER BY day ASC
                    """
                )
                c_ord = cur.fetchall()
                compare_series = {
                    "earnings": c_earn,
                    "deliveries": c_del,
                    "orders": c_ord,
                }

            cur.execute("SELECT coalesce(sum(due), 0)::float8 AS dues FROM order_allocation")
            outstanding_dues = float(cur.fetchone()["dues"])

            cur.execute(
                f"""
                SELECT
                  count(*) FILTER (WHERE g.due_date IS NOT NULL) AS with_due,
                  count(*) FILTER (
                    WHERE g.due_date IS NOT NULL
                      AND (g.first_delivered_at AT TIME ZONE 'Asia/Kolkata')::date
                       <= (g.due_date AT TIME ZONE 'Asia/Kolkata')::date
                  ) AS on_time,
                  avg(extract(epoch FROM (g.first_delivered_at - o.order_date)) / 86400.0) AS avg_days,
                  count(*) AS total_delivered,
                  count(*) FILTER (
                    WHERE g.status <> 'Delivered'
                       OR EXISTS (
                         SELECT 1 FROM garment_status_log l
                         WHERE l.garment_id = g.garment_id AND l.at > g.first_delivered_at
                       )
                  ) AS reworked
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                WHERE g.deleted_at IS NULL
                  AND o.deleted_at IS NULL
                  AND g.first_delivered_at IS NOT NULL
                  AND {g_filter}
                """
            )
            health = cur.fetchone()
            with_due = int(health["with_due"])
            total_del = int(health["total_delivered"])
            on_time_pct = round((int(health["on_time"]) / with_due) * 100, 1) if with_due > 0 else 100.0
            rework_pct = round((int(health["reworked"]) / total_del) * 100, 1) if total_del > 0 else 0.0
            avg_turnaround_days = round(float(health["avg_days"]), 1) if health["avg_days"] is not None else 0.0

            cur.execute(
                f"""
                SELECT gt.name AS label, count(*)::int AS value
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                JOIN garment_type gt ON gt.garment_type_id = g.garment_type_id
                WHERE g.deleted_at IS NULL AND o.deleted_at IS NULL
                  AND g.status <> 'Cancelled' AND o.status <> 'Cancelled'
                  AND {o_filter}
                GROUP BY gt.name
                ORDER BY value DESC, gt.name ASC
                LIMIT 8
                """
            )
            garment_mix = cur.fetchall()

            cur.execute(
                f"""
                SELECT p.method AS label, coalesce(sum(p.amount), 0)::float8 AS value
                FROM payment p
                WHERE p.deleted_at IS NULL AND p.amount > 0 AND {p_filter}
                GROUP BY p.method
                ORDER BY value DESC
                """
            )
            payment_mix = cur.fetchall()

            cur.execute(
                f"""
                SELECT
                  coalesce(sum(ot.total_cost), 0)::float8 AS billed_total,
                  count(*) FILTER (WHERE ot.total_cost IS NOT NULL)::int AS priced_orders
                FROM order_total ot
                JOIN orders o ON o.order_id = ot.order_id
                WHERE o.deleted_at IS NULL AND o.status <> 'Cancelled' AND {o_filter}
                """
            )
            billed_row = cur.fetchone()
            billed_total = float(billed_row["billed_total"])
            priced_orders = int(billed_row["priced_orders"])
            avg_order_value = round(billed_total / priced_orders, 0) if priced_orders > 0 else 0.0
            total_earnings = sum(p["value"] for p in earnings_series)
            collection_rate_pct = round(min(100.0, (total_earnings / billed_total) * 100), 1) if billed_total > 0 else 100.0

            cur.execute(
                f"""
                SELECT g.work_type AS label, count(*)::int AS value
                FROM garment g
                JOIN orders o ON o.order_id = g.order_id
                WHERE g.deleted_at IS NULL AND o.deleted_at IS NULL
                  AND g.status <> 'Cancelled' AND o.status <> 'Cancelled'
                  AND {o_filter}
                GROUP BY g.work_type
                ORDER BY value DESC
                """
            )
            work_type_mix = cur.fetchall()

            cur.execute(
                f"""
                SELECT
                  c.client_id,
                  c.client_name,
                  count(DISTINCT o.order_id)::int AS orders,
                  coalesce(sum(ot.total_cost), 0)::float8 AS revenue
                FROM orders o
                JOIN client c ON c.client_id = o.client_id
                LEFT JOIN order_total ot ON ot.order_id = o.order_id
                WHERE o.deleted_at IS NULL AND o.status <> 'Cancelled' AND c.deleted_at IS NULL AND {o_filter}
                GROUP BY c.client_id, c.client_name
                ORDER BY revenue DESC, orders DESC
                LIMIT 5
                """
            )
            top_clients = cur.fetchall()

            prev_earnings = None
            if period == "month":
                cur.execute(
                    """
                    SELECT coalesce(sum(net_received), 0)::float8 AS val
                    FROM stats_money_by_day
                    WHERE day >= (date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date - interval '1 month')
                      AND day < date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
                    """
                )
                prev_earnings = float(cur.fetchone()["val"])
            elif period == "year" and compare_series:
                prev_earnings = sum(p["value"] for p in compare_series["earnings"])

    return {
        "period": period,
        "total_earnings": total_earnings,
        "prev_earnings": prev_earnings,
        "billed_total": billed_total,
        "collection_rate_pct": collection_rate_pct,
        "avg_order_value": avg_order_value,
        "total_deliveries": sum(p["value"] for p in deliveries_series),
        "total_orders": sum(p["value"] for p in orders_series),
        "outstanding_dues": outstanding_dues,
        "on_time_pct": on_time_pct,
        "avg_turnaround_days": avg_turnaround_days,
        "rework_pct": rework_pct,
        "series": {
            "earnings": earnings_series,
            "deliveries": deliveries_series,
            "orders": orders_series,
        },
        "compare_series": compare_series,
        "garment_mix": garment_mix,
        "payment_mix": payment_mix,
        "work_type_mix": work_type_mix,
        "top_clients": top_clients,
    }


@router.get("/dues", dependencies=[Depends(require_operator)])
def stats_dues():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT
                  c.client_id,
                  c.client_name,
                  c.phone_no,
                  sum(oa.due)::float8 AS total_due
                FROM order_allocation oa
                JOIN client c ON c.client_id = oa.client_id
                WHERE c.deleted_at IS NULL AND oa.due > 0
                GROUP BY c.client_id, c.client_name, c.phone_no
                ORDER BY total_due DESC, c.client_name ASC
                """
            )
            return cur.fetchall()
