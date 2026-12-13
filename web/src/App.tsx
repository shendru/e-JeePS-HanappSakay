import { useCallback, useEffect, useState } from "react";
import AuthView from "./views/AuthView";
import MapView from "./views/MapView";
import {
  fetchCurrentDriver,
  fetchRoutes,
  getStoredToken,
  setStoredToken,
} from "./services/transitApi";
import type { AppMode, DriverProfile, RouteSummary } from "./types/transit";

type Screen = "auth" | "map";

export default function App() {
  const [routes, setRoutes] = useState<RouteSummary[]>([]);
  const [driverToken, setDriverToken] = useState<string | null>(() => getStoredToken());
  const [driver, setDriver] = useState<DriverProfile | null>(null);
  const [mode, setMode] = useState<AppMode>("commuter");
  const [screen, setScreen] = useState<Screen>("auth");

  const loadRoutes = useCallback(async () => {
    try {
      const list = await fetchRoutes();
      setRoutes(list);
    } catch {
      // Backend may still be booting; retry on interval
    }
  }, []);

  useEffect(() => {
    void loadRoutes();
    const timer = window.setInterval(() => void loadRoutes(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadRoutes]);

  // Auto-restore driver session if JWT is already saved
  useEffect(() => {
    if (!driverToken) return;
    let cancelled = false;
    fetchCurrentDriver(driverToken)
      .then((profile) => {
        if (cancelled) return;
        setDriver(profile);
        setMode("driver");
        setScreen("map");
      })
      .catch(() => {
        if (cancelled) return;
        setStoredToken(null);
        setDriverToken(null);
        setDriver(null);
      });
    return () => {
      cancelled = true;
    };
  }, [driverToken]);

  if (screen === "auth") {
    return (
      <AuthView
        routes={routes}
        onCommuterEnter={() => {
          setMode("commuter");
          setScreen("map");
        }}
        onDriverAuthenticated={(token, profile) => {
          setStoredToken(token);
          setDriverToken(token);
          setDriver(profile);
          setMode("driver");
          setScreen("map");
        }}
      />
    );
  }

  return (
    <MapView
      mode={mode}
      routes={routes}
      driver={driver}
      driverToken={driverToken}
      onOpenAuth={() => setScreen("auth")}
      onLogout={() => {
        setStoredToken(null);
        setDriverToken(null);
        setDriver(null);
        setMode("commuter");
        setScreen("auth");
      }}
    />
  );
}
