"""FastAPI entrypoint for e-JeePS."""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as routes_router
from app.core.config import get_settings
from app.core.database import close_db_pool, get_db_pool, init_db_pool
from app.core.redis_client import close_redis, get_redis, init_redis

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await init_db_pool()
    await init_redis()
    try:
        yield
    finally:
        await close_redis()
        await close_db_pool()


app = FastAPI(
    title=settings.APP_NAME,
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=False,  # Token-based JWT auth (Web + Mobile parity)
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(routes_router)


@app.get("/health", tags=["system"])
async def health_check() -> dict:
    pool = get_db_pool()
    redis = get_redis()

    db_ok = await pool.fetchval("SELECT 1;") == 1
    redis_ok = bool(await redis.ping())

    return {
        "status": "ok" if (db_ok and redis_ok) else "degraded",
        "env": settings.APP_ENV,
        "postgres": db_ok,
        "redis": redis_ok,
    }
