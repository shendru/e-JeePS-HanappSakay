/**
 * Fetches road-snapped shortest driving/walking path using public OSRM,
 * with a clean straight-line fallback if offline.
 */
export async function getShortestRoute(
  from: [number, number],
  to: [number, number],
): Promise<[number, number][]> {
  const url = `https://router.project-osrm.org/route/v1/driving/${from[0]},${from[1]};${to[0]},${to[1]}?overview=full&geometries=geojson`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) {
      return [from, to];
    }
    const data = (await resp.json()) as {
      routes?: Array<{ geometry?: { coordinates?: [number, number][] } }>;
    };
    const coords = data.routes?.[0]?.geometry?.coordinates;
    if (Array.isArray(coords) && coords.length >= 2) {
      return coords;
    }
  } catch {
    // Graceful fallback when OSRM is unreachable
  }
  return [from, to];
}
