-- Enable PostGIS for spatial route geometries and pgcrypto for UUID generation
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Official Jeepney Routes (Seeded from legacy routes.ts)
CREATE TABLE IF NOT EXISTS routes (
    id SERIAL PRIMARY KEY,
    code VARCHAR(16) NOT NULL UNIQUE, -- e.g., '7D', '7C', '6A', '7A', '1S'
    name VARCHAR(120) NOT NULL, -- e.g., 'Santiago-Canaway'
    color_hex VARCHAR(7) NOT NULL, -- e.g., '#2E6F40'
    geom GEOMETRY (LineString, 4326) NOT NULL, -- 2D WGS84 polyline
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_routes_geom ON routes USING GIST (geom);

-- 2. Driver Accounts & Jeepney Details
CREATE TABLE IF NOT EXISTS drivers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid (),
    username VARCHAR(64) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    plate_number VARCHAR(20) NOT NULL UNIQUE,
    jeepney_capacity SMALLINT NOT NULL DEFAULT 18,
    assigned_route_id INT REFERENCES routes (id) ON DELETE SET NULL,
    is_verified BOOLEAN NOT NULL DEFAULT TRUE,
    is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Anonymized Commuter Location Pings (Cold Path Storage)
CREATE TABLE IF NOT EXISTS commuter_pings (
    id BIGSERIAL PRIMARY KEY,
    ephemeral_session_id UUID NOT NULL, -- Random per-session UUID, zero PII
    route_id INT NOT NULL REFERENCES routes (id),
    lat DOUBLE PRECISION NOT NULL,
    lng DOUBLE PRECISION NOT NULL,
    h3_cell VARCHAR(15) NOT NULL, -- H3 resolution 9 or 10 hex index
    is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
    recorded_at TIMESTAMPTZ NOT NULL -- Server NOW() in prod; payload time in sim
);

CREATE INDEX IF NOT EXISTS idx_pings_rollup_lookup ON commuter_pings (
    route_id,
    is_simulated,
    recorded_at
);

CREATE INDEX IF NOT EXISTS idx_pings_h3_session ON commuter_pings (h3_cell, ephemeral_session_id);

-- 4. Pre-Aggregated Hourly Heatmap Rollup (Fast Driver Queries)
-- Counts DISTINCT sessions so 1 commuter waiting 10 mins isn't counted 100 times
CREATE TABLE IF NOT EXISTS heatmap_hourly_rollups (
    route_id INT NOT NULL REFERENCES routes (id),
    h3_cell VARCHAR(15) NOT NULL,
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Sun..6=Sat
    hour_of_day SMALLINT NOT NULL CHECK (hour_of_day BETWEEN 0 AND 23),
    is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
    unique_commuters INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (
        route_id,
        h3_cell,
        day_of_week,
        hour_of_day,
        is_simulated
    )
);