/**
 * Framework-agnostic REST & WebSocket client shared across Web today and Mobile (Capacitor) tomorrow.
 * Uses pure JWT Bearer tokens (zero cookies) and automatic WebSocket reconnect with backoff.
 */

import type {
  CommuterPingRequest,
  CommuterPingResponse,
  ConnectionStatus,
  DriverLoginRequest,
  DriverProfile,
  DriverRegisterRequest,
  DriverTelemetryPayload,
  HealthResponse,
  HeatmapResponse,
  JeepneysSnapshotMessage,
  RouteListResponse,
  RouteSummary,
  TokenResponse,
  WaitingClustersMessage,
} from "../types/transit";

const DEFAULT_API_BASE = "http://127.0.0.1:8000";
const TOKEN_STORAGE_KEY = "ejeeps_driver_jwt";

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return (configured?.trim() || DEFAULT_API_BASE).replace(/\/+$/, "");
}

export function getWsBaseUrl(): string {
  const httpBase = getApiBaseUrl();
  if (httpBase.startsWith("https://")) {
    return "wss://" + httpBase.slice("https://".length);
  }
  if (httpBase.startsWith("http://")) {
    return "ws://" + httpBase.slice("http://".length);
  }
  return httpBase;
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted webviews
  }
}

async function requestJson<T>(
  path: string,
  options: RequestInit = {},
  token?: string | null,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...options,
    headers,
  });

  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const errBody = (await response.json()) as { detail?: unknown };
      if (typeof errBody.detail === "string") {
        detail = errBody.detail;
      } else if (Array.isArray(errBody.detail) && errBody.detail.length > 0) {
        const first = errBody.detail[0] as { msg?: string };
        detail = first.msg || detail;
      }
    } catch {
      // Non-JSON error body
    }
    throw new ApiError(response.status, detail);
  }

  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// REST API Methods
// ---------------------------------------------------------------------------

export async function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/health");
}

export async function fetchRoutes(): Promise<RouteSummary[]> {
  const data = await requestJson<RouteListResponse>("/api/v1/routes");
  return data.routes;
}

export async function sendCommuterPing(
  payload: CommuterPingRequest,
): Promise<CommuterPingResponse> {
  return requestJson<CommuterPingResponse>("/api/v1/commuters/ping", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function registerDriver(
  payload: DriverRegisterRequest,
): Promise<TokenResponse> {
  return requestJson<TokenResponse>("/api/v1/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function loginDriver(
  payload: DriverLoginRequest,
): Promise<TokenResponse> {
  return requestJson<TokenResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchCurrentDriver(token: string): Promise<DriverProfile> {
  return requestJson<DriverProfile>("/api/v1/auth/me", { method: "GET" }, token);
}

export async function fetchHeatmap(
  token: string,
  params: { routeId: number; dayOfWeek: number; hourOfDay: number },
): Promise<HeatmapResponse> {
  const qs = new URLSearchParams({
    route_id: String(params.routeId),
    day_of_week: String(params.dayOfWeek),
    hour_of_day: String(params.hourOfDay),
  });
  return requestJson<HeatmapResponse>(
    `/api/v1/analytics/heatmap?${qs.toString()}`,
    { method: "GET" },
    token,
  );
}

// ---------------------------------------------------------------------------
// Reconnecting WebSocket Subscriptions
// ---------------------------------------------------------------------------

export interface CommuterSocketHandle {
  close: () => void;
}

export function subscribeCommuterRoute(
  routeId: number,
  callbacks: {
    onSnapshot: (msg: JeepneysSnapshotMessage) => void;
    onStatus?: (status: ConnectionStatus) => void;
  },
): CommuterSocketHandle {
  let ws: WebSocket | null = null;
  let closedByClient = false;
  let attempt = 0;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closedByClient) return;
    callbacks.onStatus?.(attempt === 0 ? "connecting" : "reconnecting");

    const url = `${getWsBaseUrl()}/ws/routes/${routeId}/commuter`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      attempt = 0;
      callbacks.onStatus?.("connected");
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as JeepneysSnapshotMessage;
        if (parsed.type === "jeepneys_snapshot") {
          callbacks.onSnapshot(parsed);
        }
      } catch {
        // Ignore non-JSON keepalive messages
      }
    };

    ws.onerror = () => {
      ws?.close();
    };

    ws.onclose = () => {
      if (closedByClient) {
        callbacks.onStatus?.("disconnected");
        return;
      }
      callbacks.onStatus?.("reconnecting");
      const delayMs = Math.min(10_000, 1000 * Math.pow(1.6, attempt));
      attempt += 1;
      retryTimer = window.setTimeout(connect, delayMs);
    };
  };

  connect();

  return {
    close: () => {
      closedByClient = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
      callbacks.onStatus?.("disconnected");
    },
  };
}

export interface DriverSocketHandle {
  sendTelemetry: (payload: DriverTelemetryPayload) => boolean;
  close: () => void;
}

export function connectDriverRoute(
  routeId: number,
  token: string,
  callbacks: {
    onClusters: (msg: WaitingClustersMessage) => void;
    onStatus?: (status: ConnectionStatus) => void;
    onError?: (message: string) => void;
  },
): DriverSocketHandle {
  let ws: WebSocket | null = null;
  let closedByClient = false;
  let attempt = 0;
  let retryTimer: number | null = null;

  const connect = () => {
    if (closedByClient) return;
    callbacks.onStatus?.(attempt === 0 ? "connecting" : "reconnecting");

    const url = `${getWsBaseUrl()}/ws/routes/${routeId}/driver?token=${encodeURIComponent(token)}`;
    ws = new WebSocket(url);

    ws.onopen = () => {
      attempt = 0;
      callbacks.onStatus?.("connected");
    };

    ws.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as
          | WaitingClustersMessage
          | { type: "error"; detail?: unknown };
        if (parsed.type === "waiting_clusters") {
          callbacks.onClusters(parsed);
        } else if (parsed.type === "error") {
          callbacks.onError?.("GPS telemetry rejected (check Iligan City bounds).");
        }
      } catch {
        // Ignore malformed packets
      }
    };

    ws.onerror = () => {
      ws?.close();
    };

    ws.onclose = (ev) => {
      if (closedByClient) {
        callbacks.onStatus?.("disconnected");
        return;
      }
      // 1008 = Auth or route policy violation -> don't loop infinitely
      if (ev.code === 1008) {
        callbacks.onError?.(ev.reason || "Session expired. Please sign in again.");
        callbacks.onStatus?.("disconnected");
        return;
      }
      callbacks.onStatus?.("reconnecting");
      const delayMs = Math.min(10_000, 1000 * Math.pow(1.6, attempt));
      attempt += 1;
      retryTimer = window.setTimeout(connect, delayMs);
    };
  };

  connect();

  return {
    sendTelemetry: (payload: DriverTelemetryPayload): boolean => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }
      ws.send(JSON.stringify(payload));
      return true;
    },
    close: () => {
      closedByClient = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
      callbacks.onStatus?.("disconnected");
    },
  };
}
