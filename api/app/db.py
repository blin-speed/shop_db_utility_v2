from contextlib import contextmanager
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from fastapi import HTTPException

from app.config import settings

_pool: ConnectionPool | None = None


def init_pool(dsn: str | None = None) -> ConnectionPool:
    global _pool
    if _pool is not None:
        _pool.close()
    _pool = ConnectionPool(
        conninfo=dsn or settings.database_url,
        min_size=0,
        max_size=10,
        timeout=3.0,
        kwargs={"row_factory": dict_row, "connect_timeout": 3},
        open=True,
    )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def get_pool() -> ConnectionPool:
    global _pool
    if _pool is None:
        return init_pool()
    return _pool


@contextmanager
def get_conn():
    pool = get_pool()
    with pool.connection() as conn:
        yield conn


_PG_ERROR_RULES: list[tuple[tuple[str, ...], int, str, str]] = [
    (
        ("at least one garment",),
        400,
        "NO_GARMENTS",
        "Add at least one garment before saving the order.",
    ),
    (
        ("not found",),
        404,
        "NOT_FOUND",
        "Could not find that record. It may have been removed.",
    ),
    (
        ("has no price yet", "unpriced garment"),
        400,
        "PRICE_REQUIRED",
        "Add a price for every garment before handing it over.",
    ),
    (
        ("is not ready",),
        400,
        "NOT_READY",
        "Only garments in Trial or Ready can be handed over.",
    ),
    (
        ("cost is locked",),
        409,
        "COST_LOCKED",
        "This price is locked because the garment was already handed over.",
    ),
    (
        ("needs a note",),
        400,
        "NOTE_REQUIRED",
        "Add a short note explaining why this garment is going back.",
    ),
    (
        ("is cancelled", "cannot be cancelled"),
        409,
        "CANNOT_CANCEL",
        "This item cannot be cancelled anymore.",
    ),
    (
        ("revoke the linked refund first",),
        409,
        "LINKED_REFUND",
        "This payment has a refund linked to it. Revoke the refund first.",
    ),
    (
        ("exceed the original payment",),
        400,
        "REFUND_EXCEEDS",
        "Refund amount cannot be more than the original payment.",
    ),
    (
        ("a reason is required",),
        400,
        "REASON_REQUIRED",
        "Enter a reason before revoking this payment.",
    ),
    (
        ("different clients", "does not belong to this client"),
        400,
        "CLIENT_MISMATCH",
        "That payment and order belong to different customers.",
    ),
    (
        ("already revoked", "revoked payment"),
        409,
        "ALREADY_REVOKED",
        "This payment was already revoked and cannot be changed.",
    ),
]


def handle_pg_error(err: psycopg.Error) -> HTTPException:
    msg = str(err).lower()
    if "duplicate key" in msg and "garment_type_name_live" in msg:
        return HTTPException(
            status_code=409,
            detail={
                "code": "DUPLICATE_TYPE",
                "detail": "A garment type with this name already exists.",
            },
        )
    for substrings, status_code, code, detail in _PG_ERROR_RULES:
        if any(sub in msg for sub in substrings):
            return HTTPException(
                status_code=status_code,
                detail={"code": code, "detail": detail},
            )
    if isinstance(err, psycopg.errors.InsufficientPrivilege):
        return HTTPException(
            status_code=403,
            detail={"code": "FORBIDDEN", "detail": "This action is not allowed."},
        )
    return HTTPException(
        status_code=400,
        detail={"code": "BAD_REQUEST", "detail": "Could not complete that request."},
    )
