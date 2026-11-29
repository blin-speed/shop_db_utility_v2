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


def _bucketed_series(cur, period: str, prior_year: bool = False) -> dict[str, list[dict]]:
    if period == "month":
        cur.execute(
            """
            WITH days AS (
              SELECT generate_series(
                date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date,
                (now() AT TIME ZONE 'Asia/Kolkata')::date,
                interval '1 day'
              )::date AS bucket
            ),
            e AS (SELECT day AS bucket, sum(net_received) AS v FROM stats_money_by_day GROUP BY 1),
            d AS (SELECT day AS bucket, sum(garments) AS v FROM stats_garments_delivered_by_day GROUP BY 1),
            o AS (SELECT day AS bucket, sum(orders) AS v FROM stats_orders_by_day GROUP BY 1)
            SELECT
              days.bucket::text AS day,
              coalesce(e.v, 0)::float8 AS earnings,
              coalesce(d.v, 0)::int AS deliveries,
              coalesce(o.v, 0)::int AS orders
            FROM days
            LEFT JOIN e ON e.bucket = days.bucket
            LEFT JOIN d ON d.bucket = days.bucket
            LEFT JOIN o ON o.bucket = days.bucket
            ORDER BY days.bucket ASC
            """
        )
    elif period == "year":
        offset = "- interval '1 year'" if prior_year else ""
        cur.execute(
            f"""
            WITH months AS (
              SELECT generate_series(
                (date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date {offset}),
                (date_trunc('year', now() AT TIME ZONE 'Asia/Kolkata')::date {offset} + interval '11 months'),
                interval '1 month'
              )::date AS bucket
            ),
            e AS (SELECT date_trunc('month', day)::date AS bucket, sum(net_received) AS v FROM stats_money_by_day GROUP BY 1),
            d AS (SELECT date_trunc('month', day)::date AS bucket, sum(garments) AS v FROM stats_garments_delivered_by_day GROUP BY 1),
            o AS (SELECT date_trunc('month', day)::date AS bucket, sum(orders) AS v FROM stats_orders_by_day GROUP BY 1)
            SELECT
              to_char(months.bucket, 'YYYY-MM') AS day,
              coalesce(e.v, 0)::float8 AS earnings,
              coalesce(d.v, 0)::int AS deliveries,
              coalesce(o.v, 0)::int AS orders
            FROM months
            LEFT JOIN e ON e.bucket = months.bucket
            LEFT JOIN d ON d.bucket = months.bucket
            LEFT JOIN o ON o.bucket = months.bucket
            ORDER BY months.bucket ASC
            """
        )
    else:
        cur.execute(
            """
            WITH bounds AS (
              SELECT
                coalesce(
                  least(
                    (SELECT min(date_trunc('month', day)::date) FROM stats_money_by_day),
                    (SELECT min(date_trunc('month', day)::date) FROM stats_garments_delivered_by_day),
                    (SELECT min(date_trunc('month', day)::date) FROM stats_orders_by_day)
                  ),
                  date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date
                ) AS min_m,
                date_trunc('month', now() AT TIME ZONE 'Asia/Kolkata')::date AS max_m
            ),
            months AS (
              SELECT generate_series(bounds.min_m, bounds.max_m, interval '1 month')::date AS bucket
              FROM bounds
            ),
            e AS (SELECT date_trunc('month', day)::date AS bucket, sum(net_received) AS v FROM stats_money_by_day GROUP BY 1),
            d AS (SELECT date_trunc('month', day)::date AS bucket, sum(garments) AS v FROM stats_garments_delivered_by_day GROUP BY 1),
            o AS (SELECT date_trunc('month', day)::date AS bucket, sum(orders) AS v FROM stats_orders_by_day GROUP BY 1)
            SELECT
              to_char(months.bucket, 'YYYY-MM') AS day,
              coalesce(e.v, 0)::float8 AS earnings,
              coalesce(d.v, 0)::int AS deliveries,
              coalesce(o.v, 0)::int AS orders
            FROM months
            LEFT JOIN e ON e.bucket = months.bucket
            LEFT JOIN d ON d.bucket = months.bucket
            LEFT JOIN o ON o.bucket = months.bucket
            ORDER BY months.bucket ASC
            """
        )
    rows = cur.fetchall()
    return {
        "earnings": [{"day": r["day"], "value": r["earnings"]} for r in rows],
        "deliveries": [{"day": r["day"], "value": r["deliveries"]} for r in rows],
        "orders": [{"day": r["day"], "value": r["orders"]} for r in rows],
    }


@router.get("/overview", dependencies=[Depends(require_operator)])
def stats_overview(period: str = Query(default="month", pattern="^(month|year|all)$")):
    p_filter = _period_clause("p.date", period)
    g_filter = _period_clause("g.first_delivered_at", period)
    o_filter = _period_clause("o.order_date", period)

    with get_conn() as conn:
        with conn.cursor() as cur:
            main_series = _bucketed_series(cur, period, prior_year=False)
            earnings_series = main_series["earnings"]
            deliveries_series = main_series["deliveries"]
            orders_series = main_series["orders"]

            compare_series = None
            if period == "year":
                compare_series = _bucketed_series(cur, "year", prior_year=True)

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
