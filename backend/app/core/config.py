"""Application settings loaded from the root .env file."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

# Resolve root .env: backend/app/core/config.py -> project root
PROJECT_ROOT = Path(__file__).resolve().parents[3]
ENV_FILE = PROJECT_ROOT / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "e-JeePS API"
    APP_ENV: Literal["production", "simulation", "development"] = "simulation"
    APP_TIMEZONE: str = "Asia/Manila"

    DATABASE_URL: str = (
        "postgresql+asyncpg://jeepney_user:change_me_local@localhost:5432/jeepney_db"
    )
    REDIS_URL: str = "redis://localhost:6379/0"

    # Auth / JWT
    JWT_SECRET: str = "replace_with_a_long_random_string"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 60 * 24  # 24 hours

    # Iligan City GPS validation bounding box
    CITY_MIN_LAT: float = 8.15
    CITY_MAX_LAT: float = 8.32
    CITY_MIN_LNG: float = 124.18
    CITY_MAX_LNG: float = 124.33

    # Real-time hot-path & analytics tuning
    JEEPNEY_TTL_SECONDS: int = 60
    COMMUTER_TTL_SECONDS: int = 90
    H3_RESOLUTION: int = 9
    MAX_WAITING_SPEED_KPH: float = 10.0

    # WebSocket & cold-path worker intervals
    WS_COMMUTER_PUSH_SECONDS: float = 2.0
    WS_DRIVER_CLUSTER_PUSH_SECONDS: float = 3.0
    PING_FLUSH_INTERVAL_SECONDS: float = 5.0
    PING_BATCH_SIZE: int = 250
    PING_STREAM_KEY: str = "stream:commuter_pings"
    PING_CONSUMER_GROUP: str = "cg:cold_path"

    # CORS origins (comma-separated in .env if needed)
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def asyncpg_dsn(self) -> str:
        """asyncpg.create_pool expects postgresql:// rather than postgresql+asyncpg://."""
        if self.DATABASE_URL.startswith("postgresql+asyncpg://"):
            return self.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://", 1)
        return self.DATABASE_URL

    @property
    def is_simulation_mode(self) -> bool:
        return self.APP_ENV == "simulation"

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
