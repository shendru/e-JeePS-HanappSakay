"""Driver registration, login, and profile endpoints (JWT Bearer)."""

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import get_current_driver
from app.core.config import get_settings
from app.core.database import get_db_pool
from app.core.security import create_access_token, hash_password, verify_password
from app.schemas.contracts import (
    DriverLoginRequest,
    DriverProfile,
    DriverRegisterRequest,
    TokenResponse,
)

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register_driver(payload: DriverRegisterRequest) -> TokenResponse:
    settings = get_settings()
    pool = get_db_pool()

    # Verify assigned route exists
    route_exists = await pool.fetchval(
        "SELECT 1 FROM routes WHERE id = $1 AND is_active = TRUE;",
        payload.assigned_route_id,
    )
    if not route_exists:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Route ID {payload.assigned_route_id} does not exist.",
        )

    # Never allow simulated driver accounts when running in production mode
    is_simulated = bool(payload.is_simulated) if settings.is_simulation_mode else False
    normalized_plate = payload.plate_number.strip().upper()
    normalized_username = payload.username.strip().lower()
    pw_hash = hash_password(payload.password)

    try:
        row = await pool.fetchrow(
            """
            INSERT INTO drivers (
                username,
                password_hash,
                plate_number,
                jeepney_capacity,
                assigned_route_id,
                is_simulated
            )
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING
                id,
                username,
                plate_number,
                jeepney_capacity,
                assigned_route_id,
                is_verified,
                is_simulated;
            """,
            normalized_username,
            pw_hash,
            normalized_plate,
            payload.jeepney_capacity,
            payload.assigned_route_id,
            is_simulated,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Username or plate number is already registered.",
        )

    driver = DriverProfile(**dict(row))
    token = create_access_token(
        subject=str(driver.id),
        extra_claims={
            "plate": driver.plate_number,
            "route_id": driver.assigned_route_id,
            "sim": driver.is_simulated,
        },
    )
    return TokenResponse(access_token=token, driver=driver)


@router.post("/login", response_model=TokenResponse)
async def login_driver(payload: DriverLoginRequest) -> TokenResponse:
    pool = get_db_pool()
    normalized_username = payload.username.strip().lower()

    row = await pool.fetchrow(
        """
        SELECT
            id,
            username,
            password_hash,
            plate_number,
            jeepney_capacity,
            assigned_route_id,
            is_verified,
            is_simulated
        FROM drivers
        WHERE username = $1;
        """,
        normalized_username,
    )
    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    driver = DriverProfile(
        id=row["id"],
        username=row["username"],
        plate_number=row["plate_number"],
        jeepney_capacity=row["jeepney_capacity"],
        assigned_route_id=row["assigned_route_id"],
        is_verified=row["is_verified"],
        is_simulated=row["is_simulated"],
    )
    token = create_access_token(
        subject=str(driver.id),
        extra_claims={
            "plate": driver.plate_number,
            "route_id": driver.assigned_route_id,
            "sim": driver.is_simulated,
        },
    )
    return TokenResponse(access_token=token, driver=driver)


@router.get("/me", response_model=DriverProfile)
async def get_me(driver: DriverProfile = Depends(get_current_driver)) -> DriverProfile:
    return driver
