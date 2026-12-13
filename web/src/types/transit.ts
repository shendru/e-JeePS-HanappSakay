/** Frozen TypeScript contracts mirroring backend/app/schemas/contracts.py */

export interface GeoJSONLineString {
  type: "LineString";
  coordinates: [number, number][]; // [lng, lat]
}

export interface RouteSummary {
  id: number;
  code: string;
  name: string;
  color_hex: string;
  active_jeepneys: number;
  length_km: number | null;
  geometry: GeoJSONLineString;
}

export interface RouteListResponse {
  routes: RouteSummary[];
}

export interface DriverProfile {
  id: string;
  username: string;
  plate_number: string;
  jeepney_capacity: number;
  assigned_route_id: number | null;
  is_verified: boolean;
  is_simulated: boolean;
}

export interface DriverRegisterRequest {
  username: string;
  password: string;
  plate_number: string;
  jeepney_capacity: number;
  assigned_route_id: number;
  is_simulated?: boolean;
}

export interface DriverLoginRequest {
  username: string;
  password: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  driver: DriverProfile;
}

export interface CommuterPingRequest {
  session_id: string;
  route_id: number;
  lat: number;
  lng: number;
  timestamp: string;
}

export interface CommuterPingResponse {
  accepted: boolean;
  filtered_reason: string | null;
  h3_cell: string | null;
  recorded_at: string;
}

export interface DriverTelemetryPayload {
  lat: number;
  lng: number;
  heading: number;
  speed_kph: number;
  timestamp: string;
}

export interface ActiveJeepney {
  driver_id: string;
  plate_number: string;
  route_id: number;
  lat: number;
  lng: number;
  heading: number;
  speed_kph: number;
  updated_at: string;
}

export interface JeepneysSnapshotMessage {
  type: "jeepneys_snapshot";
  route_id: number;
  server_time: string;
  jeepneys: ActiveJeepney[];
}

export interface WaitingCluster {
  h3_cell: string;
  lat: number;
  lng: number;
  count: number;
}

export interface WaitingClustersMessage {
  type: "waiting_clusters";
  route_id: number;
  server_time: string;
  total_waiting: number;
  clusters: WaitingCluster[];
}

export interface HeatmapCell {
  h3_cell: string;
  lat: number;
  lng: number;
  unique_commuters: number;
  intensity: number;
}

export interface HeatmapResponse {
  route_id: number;
  day_of_week: number;
  hour_of_day: number;
  is_simulated: boolean;
  cells: HeatmapCell[];
}

export interface HealthResponse {
  status: string;
  env: string;
  postgres: boolean;
  redis: boolean;
}

export type AppMode = "commuter" | "driver";
export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "reconnecting";
