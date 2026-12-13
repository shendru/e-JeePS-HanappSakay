"""End-to-end smoke test for Phase 2 backend (Auth, Hot Path WS, Speed Filter, Cold Path H3 Heatmap).

Run while FastAPI is running on port 8000 (using simulator/.venv which has httpx & websockets):
    .\simulator\.venv\Scripts\Activate.ps1
    python .\backend\scripts\verify_phase2.py
"""

import asyncio
from datetime import datetime, timedelta, timezone
import json
from uuid import uuid4

import httpx
import websockets

BASE_HTTP = "http://127.0.0.1:8000"
BASE_WS = "ws://127.0.0.1:8000"


async def main() -> None:
    suffix = uuid4().hex[:6]
    username = f"sim_driver_{suffix}"
    plate = f"ILG-{suffix.upper()[:4]}"
    route_id = 2  # Santiago-Canaway (7C)

    async with httpx.AsyncClient(base_url=BASE_HTTP, timeout=10.0) as client:
        # 1. Health check
        health = (await client.get("/health")).json()
        print("1) /health:", health)
        assert health["status"] == "ok", "Backend health check failed!"

        # 2. Register & Login Driver
        reg_resp = await client.post(
            "/api/v1/auth/register",
            json={
                "username": username,
                "password": "testpassword123",
                "plate_number": plate,
                "jeepney_capacity": 18,
                "assigned_route_id": route_id,
                "is_simulated": True,
            },
        )
        assert reg_resp.status_code == 201, f"Register failed: {reg_resp.text}"
        token = reg_resp.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        print(f"2) Registered driver {username} ({plate}) -> JWT issued")

        me_resp = await client.get("/api/v1/auth/me", headers=headers)
        assert me_resp.status_code == 200
        print("3) /auth/me verified:", me_resp.json()["plate_number"])

        # 3. Commuter pings (Monday 07:30 Asia/Manila = 23:30 UTC Sunday)
        # 2026-01-05 07:30+08:00 is a Monday (PostgreSQL DOW=1, hour=7)
        manila_tz = timezone(timedelta(hours=8))
        sim_time = datetime(2026, 1, 5, 7, 30, 0, tzinfo=manila_tz)

        # Stationary commuter #1 sends 2 pings (should count as 1 unique commuter in heatmap!)
        c1 = str(uuid4())
        for offset_s in (0, 10):
            r = await client.post(
                "/api/v1/commuters/ping",
                json={
                    "session_id": c1,
                    "route_id": route_id,
                    "lat": 8.24510,
                    "lng": 124.24308,
                    "timestamp": (sim_time + timedelta(seconds=offset_s)).isoformat(),
                },
            )
            assert r.status_code == 200 and r.json()["accepted"] is True
        print("4) Stationary commuter #1 accepted (2 pings -> H3 cell:", r.json()["h3_cell"], ")")

        # Riding commuter #2 jumps ~250m in 10 seconds (~90 kph) -> should be filtered out!
        c2 = str(uuid4())
        r_first = await client.post(
            "/api/v1/commuters/ping",
            json={
                "session_id": c2,
                "route_id": route_id,
                "lat": 8.24510,
                "lng": 124.24308,
                "timestamp": sim_time.isoformat(),
            },
        )
        assert r_first.json()["accepted"] is True
        r_fast = await client.post(
            "/api/v1/commuters/ping",
            json={
                "session_id": c2,
                "route_id": route_id,
                "lat": 8.24280,
                "lng": 124.24308,
                "timestamp": (sim_time + timedelta(seconds=10)).isoformat(),
            },
        )
        print("5) Riding commuter speed filter result:", r_fast.json())
        assert r_fast.json()["accepted"] is False

        # 4. Real-time WebSocket Hot Path test (Driver sends GPS, Commuter sees Jeepney, Driver sees Clusters)
        driver_ws_url = f"{BASE_WS}/ws/routes/{route_id}/driver?token={token}"
        commuter_ws_url = f"{BASE_WS}/ws/routes/{route_id}/commuter"

        async with websockets.connect(driver_ws_url) as d_ws:
            # Driver receives live anonymized waiting clusters
            cluster_msg = json.loads(await asyncio.wait_for(d_ws.recv(), timeout=5.0))
            print("6) Driver WS received waiting_clusters:", cluster_msg)
            assert cluster_msg["type"] == "waiting_clusters"
            assert cluster_msg["total_waiting"] >= 1

            # Driver streams telemetry
            await d_ws.send(
                json.dumps(
                    {
                        "lat": 8.24366,
                        "lng": 124.24225,
                        "heading": 195.0,
                        "speed_kph": 24.5,
                        "timestamp": sim_time.isoformat(),
                    }
                )
            )
            await asyncio.sleep(0.3)

            # Commuter connects and immediately receives the active jeepney
            async with websockets.connect(commuter_ws_url) as c_ws:
                snap = json.loads(await asyncio.wait_for(c_ws.recv(), timeout=5.0))
                print("7) Commuter WS received jeepneys_snapshot:", snap)
                assert snap["type"] == "jeepneys_snapshot"
                plates = [j["plate_number"] for j in snap["jeepneys"]]
                assert plate in plates, f"Expected {plate} in {plates}"

        # 5. Cold Path Flush & Historical H3 Heatmap check
        flush_resp = await client.post("/api/v1/analytics/flush", headers=headers)
        print("8) Cold-path flush response:", flush_resp.json())

        hm_resp = await client.get(
            "/api/v1/analytics/heatmap",
            params={"route_id": route_id, "day_of_week": 1, "hour_of_day": 7},
            headers=headers,
        )
        assert hm_resp.status_code == 200, f"Heatmap query failed: {hm_resp.text}"
        hm_data = hm_resp.json()
        print("9) Historical H3 Heatmap (Mon 07:00 Manila):", hm_data)
        assert len(hm_data["cells"]) >= 1

    print("\nALL PHASE 2 CHECKS PASSED!")


if __name__ == "__main__":
    asyncio.run(main())
