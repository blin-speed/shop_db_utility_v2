import hashlib
import hmac
from typing import Any

from fastapi import HTTPException

from app.config import settings

_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_code_to_id: dict[str, int] = {}


def encode_order_id(order_id: int) -> str:
    digest = hmac.new(
        settings.session_secret.encode("utf-8"),
        f"order:{int(order_id)}".encode("utf-8"),
        hashlib.sha256,
    ).digest()
    val = int.from_bytes(digest[:5], "big")
    chars = []
    for _ in range(8):
        chars.append(_ALPHABET[val & 31])
        val >>= 5
    code = f"TF-{''.join(chars)}"
    _code_to_id[code] = int(order_id)
    return code


def resolve_order_id(conn: Any, id_or_code: str) -> int:
    raw = str(id_or_code).strip()
    if raw.isdigit():
        return int(raw)

    upper = raw.upper()
    if upper in _code_to_id:
        return _code_to_id[upper]

    with conn.cursor() as cur:
        cur.execute("SELECT order_id FROM orders WHERE deleted_at IS NULL")
        for row in cur.fetchall():
            encode_order_id(int(row["order_id"]))

    if upper in _code_to_id:
        return _code_to_id[upper]

    raise HTTPException(
        status_code=404,
        detail={"code": "NOT_FOUND", "detail": "Could not find that order."},
    )
