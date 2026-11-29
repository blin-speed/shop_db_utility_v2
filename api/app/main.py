from contextlib import asynccontextmanager
import logging
from pathlib import Path

import psycopg
import psycopg_pool
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

logger = logging.getLogger("tailor_shop")

from app.db import close_pool, init_pool
from app.routes import (
    advanced,
    auth,
    clients,
    delivery,
    garment_types,
    garments,
    health,
    home,
    orders,
    patron,
    payments,
    sketches,
    stats,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_pool()
    try:
        yield
    finally:
        close_pool()


app = FastAPI(title="Tailor Shop API", version="0.1.0", lifespan=lifespan)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException):
    if isinstance(exc.detail, dict):
        return JSONResponse(status_code=exc.status_code, content=exc.detail)
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


@app.exception_handler(psycopg.OperationalError)
@app.exception_handler(psycopg_pool.PoolTimeout)
async def db_unavailable_handler(_request: Request, _exc: Exception):
    logger.warning("Database connection failed (is Docker / tailor-pg running?)")
    return JSONResponse(
        status_code=503,
        content={
            "code": "DB_UNAVAILABLE",
            "detail": "Database is offline. Start Docker / Postgres (tailor-pg) and refresh.",
        },
    )


app.include_router(health.router)
app.include_router(auth.router)
app.include_router(home.router)
app.include_router(clients.router)
app.include_router(orders.router)
app.include_router(garments.router)
app.include_router(garment_types.router)
app.include_router(sketches.router)
app.include_router(delivery.router)
app.include_router(payments.router)
app.include_router(stats.router)
app.include_router(advanced.router)
app.include_router(patron.router)

_WEB_DIST = Path(__file__).resolve().parents[2] / "web" / "dist"
if _WEB_DIST.is_dir():
    assets_dir = _WEB_DIST / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    async def spa_fallback(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="Not found")
        candidate = _WEB_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(_WEB_DIST / "index.html"))
