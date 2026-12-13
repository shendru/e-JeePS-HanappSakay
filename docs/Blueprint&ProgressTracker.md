# e-JeePS — Project Blueprint & Progress Tracker

## 1. Project Overview

A real-time transit visibility platform connecting **Commuters** and **Jeepney Drivers** (Iligan City routes: `7D`, `7C`, `6A`, `7A`, `1S`):

- **Commuters (Free, Zero-Login):** Select one or more jeepney routes to see live, active jeepneys driving along them, plus search Iligan City locations to plot shortest-path trips. In exchange, the app anonymously shares their GPS location (`lat`, `lng`) and `timestamp`—nothing else.
- **Jeepney Drivers (Authenticated):** Register with basic account and jeepney details (`plate_number`, `jeepney_capacity`, `assigned_route_id`). While driving, they see their own highlighted jeepney, fellow jeepneys on the same route, live road-snapped waiting commuter clusters, and a historical **demand heatmap** controlled via a floating day/hour time-slider overlay.
- **Platform Strategy:** Build a **responsive desktop web + mobile-app-like web application** first, engineered so the exact same UI, JWT auth flow, and backend communication protocol carry directly into the future **mobile application** (iOS/Android).
- **Simulation Strategy:** Build a **production-ready backend** and a **Python simulator** that communicates with the backend using the exact same REST/WebSocket contracts as real end-user devices.

---

## 2. Tech Stack

| Layer                        | Technology                                                                                          | Role                                                                                                                                                                                                             |
| :--------------------------- | :-------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frontend UI**              | **React (Vite + TypeScript + Yarn) + Tailwind CSS v4**                                              | Elevated responsive web app (Lagoon Aqua & Abyssal Indigo theme; desktop floating side card + mobile collapsible bottom sheet); packageable to iOS/Android later via **Capacitor**.                              |
| **Interactive Map & Search** | **MapLibre GL JS v6** + MapTiler `streets-v2-light` & Geocoding / CARTO Positron & Photon fallbacks | Minimalist daytime WebGL vector maps with hidden building clutter, white-cased routes, vector SVG markers, road-snapped H3 heatmaps/clusters, 60fps interpolated jeepneys, and Iligan-scoped place autocomplete. |
| **Backend API**              | **FastAPI (Python)** + `asyncpg` + `bcrypt` + JWT                                                   | Async REST + WebSockets; shares Pydantic schemas with the Python simulator.                                                                                                                                      |
| **Live State (Hot Path)**    | **Redis** (Geospatial + Streams)                                                                    | In-memory active jeepney & waiting commuter coordinates with TTL expiry + async ping buffer stream.                                                                                                              |
| **Database & Analytics**     | **PostgreSQL + PostGIS + Uber H3**                                                                  | Persistent driver accounts, route `LineString` geometries, anonymized commuter pings, and H3 hex-grid heatmap rollups.                                                                                           |
| **Orchestration**            | **Docker Compose**                                                                                  | Runs PostGIS (`ejeeps_postgres`) and Redis (`ejeeps_redis`) locally in one command.                                                                                                                              |

---

## 3. Web-to-Mobile Compatibility Rules

To ensure today's web app transitions cleanly to mobile without rewrites:

1. **Responsive Web & Mobile-App Shell:** Full-screen map canvas (`100dvh`), floating desktop side card (`>= 768px`) that seamlessly transforms into a thumb-friendly collapsible mobile bottom sheet (`< 768px`) with swipeable route chips.
2. **Token-Based Auth:** Use **JWT Bearer tokens** (headers / WebSocket `?token=` or `Authorization` handshake) instead of browser-only cookies (`allow_credentials=False`).
3. **Shared API Client:** Isolate all REST and WebSocket reconnect logic into a framework-agnostic TypeScript module (`web/src/services/transitApi.ts`).
4. **Pluggable Location Service:** Wrap GPS access behind a `LocationService` interface (`web/src/services/locationService.ts` — browser `navigator.geolocation.watchPosition()` on web; swappable to native background GPS on mobile).

---

## 4. Phased Course of Action & Checklist

### Phase 1: Data Models & Unified Protocol Contracts (COMPLETE — Committed to GitHub)

- [x] Set up monorepo structure (`/backend`, `/web` via Vite + Yarn + ESLint, `/simulator`, root `docker-compose.yml`).
- [x] Boot PostgreSQL + PostGIS and Redis via Docker Compose and verify health.
- [x] Define PostgreSQL + PostGIS schema (`backend/db/init.sql`): `routes`, `drivers`, `commuter_pings`, `heatmap_hourly_rollups`.
- [x] Seed the 5 Iligan City routes (`7D`, `7C`, `6A`, `7A`, `1S`) into PostGIS (`backend/seeds/routes.json`, `seed_routes.py`) and generate simulator configs (`simulator/config/hotspots.json`, `demand_curves.json`).
- [x] Freeze JSON contracts (Pydantic schemas in `backend/app/schemas/contracts.py`) and verify `/health` + `/api/v1/routes`.

### Phase 2: Production Backend (Hot Path, Cold Path & Sim Mode) (COMPLETE — Committed to GitHub)

- [x] **Driver Auth Endpoints (`backend/app/api/auth.py`, `deps.py`):** `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me` (JWT Bearer).
- [x] **Real-Time Hot Path (`backend/app/services/hot_path.py`, `api/ws.py`, `api/commuters.py`):** Live Redis Geo + TTL pruning, Driver/Commuter WebSockets, >10 km/h riding commuter filter, H3 centroid clustering.
- [x] **Asynchronous Cold Path (`backend/app/services/cold_path_worker.py`, `api/analytics.py`):** Redis Stream -> `asyncpg COPY` -> Uber H3 resolution 9 hourly rollups (`COUNT(DISTINCT ephemeral_session_id)` in `Asia/Manila` time).
- [x] **Simulation Hooks (`APP_ENV=simulation`):** Honored timestamps, `is_simulated = TRUE`, manual flush endpoint.
- [x] Ran `backend/scripts/verify_phase2.py` — all 9 end-to-end checks passed.

### Phase 3: Python Traffic & Commuter Simulator (COMPLETE — Verified & Backfilled)

- [x] Built async Python simulator (`simulator/run_simulator.py`, `sim/geo.py`, `sim/config_loader.py`, `sim/agents.py`, `sim/backfill.py`) hitting exact production endpoints.
- [x] Simulated route-following jeepneys along GeoJSON `LineString` coordinates (15–35 km/h, traffic/loading stops, GPS jitter) via Driver WebSockets.
- [x] Simulated time-shaped commuter demand hotspots using `simulator/config/hotspots.json` and `demand_curves.json` with 25m boarding despawn.
- [x] Verified live simulator (`--mode verify` -> ALL PHASE 3 SIMULATOR CHECKS PASSED!) and backfilled 7-day × 24-hour H3 heatmaps (`--mode backfill`).

### Phase 4: Responsive Web & Mobile-App UI (COMPLETE)

- [x] Installed `maplibre-gl`, `lucide-react`, `tailwindcss`, and `@tailwindcss/vite` in `web/`.
- [x] Unified the **Lagoon Aqua (`#2BE4A7` / `#0D9488`) & Abyssal Indigo (`#0B1528` → `#0E434D`)** elevated UI system across `AuthView.tsx`, `SideMenu.tsx`, `MapView.tsx`, `PUVRoutes.tsx`, and `TermsModal.tsx` (layered gradient banners with decorative rings, overlapping curved white sheets, frosted top telemetry bar, desktop floating side card, mobile collapsible bottom sheet + swipeable route chips, and matched mode-switch / exit cards inside `SideMenu.tsx`).
- [x] Configured minimalist daytime vector basemap (MapTiler `streets-v2-light` + keyless CARTO Positron fallback) with hidden building polygons, Iligan City `maxBounds`, and CSS canvas resize-loop locks.
- [x] Upgraded map and panel markers from emojis to consistent vector assets: blue pulsing commuter self-locator badge, blue teardrop waiting commuter pins (with overflow badges), orange teardrop destination pin (`#F97316`), distinct `YOU` driver marker, and Lucide `UserRound` counters in `SideMenu.tsx`.
- [x] Verified **Commuter View (Zero-Login):** Multi-route toggles (`PUVRoutes.tsx` switches + mobile swipeable route chips), live WebSocket subscriptions, 60fps interpolated jeepney SVGs, anonymous waiting pings, Demo Iligan GPS, aligned `TermsModal.tsx`, and **Plan Your Trip** shortest-path routing with Iligan-scoped place autocomplete (`web/src/services/geocoding.ts`: MapTiler Geocoding primary + keyless Photon fallback + instant local Iligan landmark presets + coordinate input support).
- [x] Verified **Driver View (Authenticated):** Login/registration with simulator auto-fill, aligned Start/Stop Driving controls (Lagoon Aqua `#2BE4A7` when offline, Abyssal Indigo `#0B1528` while driving, with bottom margin clearance in both `SideMenu.tsx` and the floating map button), immediate stationary `YOU` marker with automatic live Iligan GPS upgrade + Screen Wake Lock notice, live visibility of fellow jeepneys on the same route, road-snapped (`snapPointToRoutes`) H3 waiting clusters, layered floating **Demand Heatmap** day/hour time-slider card (`MapView.tsx`, auto-synced to current Manila time when closed), and matched _"Not driving today?"_ exit card.
- [x] Verified end-to-end integration with the Python simulator.

### Phase 5: Hardening, Load Testing & Mobile Packaging — NEXT UP

- [ ] Add rate limiting (e.g., max 1 ping per 3s per session/IP) and TLS (`https://` / `wss://`).
- [ ] Load-test backend using scaled Python simulator (e.g., 150–200 jeepneys, 2,000–3,000 commuters).
- [ ] Package web app with Capacitor and swap in native background GPS adapter.

---

## 5. Edge Cases & Safeguards Enforced

- **Prevent Heatmap Double-Counting:** Aggregate heatmaps by `COUNT(DISTINCT ephemeral_session_id)` per H3 cell and time window, never raw ping count.
- **Filter Out Riding Commuters:** Drop commuter pings from the "waiting" layer and heatmap if calculated speed exceeds walking pace (> 10 km/h).
- **Commuter Location Privacy & Road Alignment:** Group live waiting commuter pins into anonymized H3 clusters and snap rendered clusters/heatmap circles onto the nearest active route polyline (`snapPointToRoutes`) so markers stay aligned with roads.
- **Iligan-Scoped Search & Keyless Fallback:** Lock forward geocoding (`web/src/services/geocoding.ts`) to Iligan City's bounding box (`124.08, 8.08, 124.42, 8.38`) and automatically fall back from MapTiler to Photon (OpenStreetMap) if `VITE_MAPTILER_KEY` is absent or returns no matches.
- **Browser Background Throttling:** Use the Screen Wake Lock API (`web/src/services/wakeLock.ts`) and display a "Keep screen active while driving" notice on the web version until native mobile background tracking is added.
- **Map Viewport Stability:** Lock MapLibre canvas dimensions in CSS and enforce Iligan City `maxBounds` to prevent ResizeObserver expansion loops or accidental camera drift.

---

## 6. Current Status

- **Active Phase:** Phase 4 complete — Lagoon Aqua & Abyssal Indigo UI redesign (`AuthView.tsx`, `SideMenu.tsx`, `MapView.tsx`, `PUVRoutes.tsx`, `TermsModal.tsx`), vector markers, layered floating Demand Heatmap slider, and Iligan City trip autocomplete are in place; ready to commit Phase 4 to GitHub and begin Phase 5 (Hardening, Load Testing & Mobile Packaging).
- **Completed:** Phases 1, 2, 3, and 4 (Database/Contracts, Production Backend, Async Simulator + 7-day H3 Backfill, Responsive Web & Mobile-App Frontend with Lagoon Aqua & Abyssal Indigo overhaul).
- **Next Step:** Optionally align `ShowMap.tsx` / `index.css` accents, commit Phase 4 changes to GitHub, then move into Phase 5 (rate limiting, load testing, and Capacitor mobile packaging).
