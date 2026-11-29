from collections import defaultdict
import time
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response

from app.db import get_conn
from app.order_codes import encode_order_id

router = APIRouter(prefix="/api/patron", tags=["patron"])

RATE_LIMIT_MAX = 30
RATE_LIMIT_WINDOW = 60.0
CACHE_TTL_SECONDS = 60.0

_rate_buckets: dict[str, list[float]] = defaultdict(list)
_patron_cache: dict[str, tuple[float, Any]] = {}


def clear_patron_cache() -> None:
    _patron_cache.clear()


def reset_rate_limits() -> None:
    _rate_buckets.clear()


def _check_rate_limit(ip: str) -> None:
    now = time.monotonic()
    bucket = [ts for ts in _rate_buckets[ip] if now - ts < RATE_LIMIT_WINDOW]
    if len(bucket) >= RATE_LIMIT_MAX:
        _rate_buckets[ip] = bucket
        raise HTTPException(
            status_code=429,
            detail={"code": "RATE_LIMITED", "detail": "Too many requests. Please try again in a minute."},
        )
    if len(_rate_buckets) > 5000:
        _rate_buckets.clear()
    bucket.append(now)
    _rate_buckets[ip] = bucket


@router.get("/{token}")
def get_patron(token: str, request: Request, response: Response):
    client_ip = request.client.host if request.client else "unknown"
    _check_rate_limit(client_ip)

    response.headers["X-Robots-Tag"] = "noindex, nofollow"
    response.headers["Referrer-Policy"] = "no-referrer"

    now = time.monotonic()
    cached = _patron_cache.get(token)
    if cached and (now - cached[0]) < CACHE_TTL_SECONDS:
        data = cached[1]
    else:
        with get_conn() as conn:
            with conn.transaction():
                with conn.cursor() as cur:
                    cur.execute("SELECT get_patron_view(%s) AS view_data", (token,))
                    row = cur.fetchone()
                    data = row["view_data"] if row else None
        if data is not None:
            if len(_patron_cache) > 5000:
                _patron_cache.clear()
            _patron_cache[token] = (now, data)

    if data is None:
        raise HTTPException(
            status_code=404,
            detail={
                "code": "NOT_FOUND",
                "detail": "This order link is no longer active. Please ask the shop for your latest link.",
            },
        )
    # Replace sequential numeric order_id with opaque order_code
    masked = {
        **data,
        "orders": [
            {
                **{k: v for k, v in o.items() if k != "order_id"},
                "order_code": encode_order_id(o["order_id"]),
            }
            for o in (data.get("orders") or [])
        ],
    }
    return masked
