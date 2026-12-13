"""Shared authentication dependencies for REST endpoints and WebSocket handshakes."""

from typing import Optional
from uuid import UUID

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.database import get_db_pool
from app.core.security import decode_access_token
from app.schemas.contracts import DriverProfile

bearer_scheme = HTTPBearer(auto_error=False)


async def authenticate_driver_token(token: str) -> Optional[DriverProfile]:
    """Decode a JWT access token and load the corresponding driver from PostgreSQL."""
    payload = decode_access_token(token)
    if not payload or "sub" not in payload:
        return None

    try:
        driver_id = UUID(str(payload["sub"]))
    except ValueError:
        return None

    pool = get_db_pool()
    row = await pool.fetchrow(
        """
        SELECT
            id,
            username,
            plate_number,
            jeepney_capacity,
            assigned_route_id,
            is_verified,
            is_simulated
        FROM drivers
        WHERE id = $1;
        """,
        driver_id,
    )
    if row is None:
        return None

    return DriverProfile(
        id=row["id"],
        username=row["username"],
        plate_number=row["plate_number"],
        jeepney_capacity=row["jeepney_capacity"],
        assigned_route_id=row["assigned_route_id"],
        is_verified=row["is_verified"],
        is_simulated=row["is_simulated"],
    )


async def get_current_driver(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> DriverProfile:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization Bearer token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    driver = await authenticate_driver_token(credentials.credentials)
    if driver is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired driver token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return driver
