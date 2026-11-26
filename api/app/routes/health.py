from fastapi import APIRouter
from app.db import get_conn

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/healthz")
def healthz():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT 1")
    return {"status": "ok"}
