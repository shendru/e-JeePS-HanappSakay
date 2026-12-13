"""Idempotent PostGIS route seeder for e-JeePS.

Usage (from project root with backend/.venv activated):
    python backend/seeds/seed_routes.py
"""

import asyncio
import json
import os
from pathlib import Path

import asyncpg

# Resolve paths relative to this script
SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent.parent
ROUTES_FILE = SCRIPT_DIR / "routes.json"
ENV_FILE = PROJECT_ROOT / ".env"


def load_env_file(path: Path) -> None:
    """Minimal .env loader (avoids hard dependency if python-dotenv isn't installed)."""
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def get_asyncpg_dsn() -> str:
    load_env_file(ENV_FILE)
    dsn = os.getenv(
        "DATABASE_URL",
        "postgresql://jeepney_user:change_me_local@localhost:5432/jeepney_db",
    )
    # SQLAlchemy URLs use postgresql+asyncpg://; asyncpg.connect expects postgresql://
    if dsn.startswith("postgresql+asyncpg://"):
        dsn = dsn.replace("postgresql+asyncpg://", "postgresql://", 1)
    return dsn


async def seed_routes() -> None:
    if not ROUTES_FILE.exists():
        raise FileNotFoundError(f"Could not find {ROUTES_FILE}")

    routes = json.loads(ROUTES_FILE.read_text(encoding="utf-8"))
    dsn = get_asyncpg_dsn()

    conn = await asyncpg.connect(dsn)
    try:
        async with conn.transaction():
            for route in routes:
                geojson_str = json.dumps(
                    {
                        "type": "LineString",
                        "coordinates": route["coordinates"],
                    }
                )
                await conn.execute(
                    """
                    INSERT INTO routes (code, name, color_hex, geom)
                    VALUES ($1, $2, $3, ST_SetSRID(ST_GeomFromGeoJSON($4), 4326))
                    ON CONFLICT (code) DO UPDATE
                    SET
                        name = EXCLUDED.name,
                        color_hex = EXCLUDED.color_hex,
                        geom = EXCLUDED.geom,
                        is_active = TRUE;
                    """,
                    route["code"],
                    route["name"],
                    route["color_hex"],
                    geojson_str,
                )

        rows = await conn.fetch(
            """
            SELECT
                id,
                code,
                name,
                color_hex,
                ST_NPoints(geom) AS points,
                ROUND((ST_Length(geom::geography) / 1000.0)::numeric, 2) AS length_km
            FROM routes
            ORDER BY id;
            """
        )

        print("\nSeeded routes in PostGIS:")
        print(f"{'ID':<4} {'Code':<6} {'Color':<9} {'Pts':<6} {'Km':<7} Name")
        print("-" * 72)
        for row in rows:
            print(
                f"{row['id']:<4} {row['code']:<6} {row['color_hex']:<9} "
                f"{row['points']:<6} {row['length_km']:<7} {row['name']}"
            )
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(seed_routes())
