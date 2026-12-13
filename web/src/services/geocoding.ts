export interface PlaceSuggestion {
  id: string;
  name: string;
  subtitle: string;
  coords: [number, number]; // [lng, lat]
  source: "preset" | "maptiler" | "photon";
}

interface PresetPlace extends PlaceSuggestion {
  keywords: string[];
}

const MAPTILER_KEY = (
  import.meta.env.VITE_MAPTILER_KEY as string | undefined
)?.trim();

// Matches ShowMap.tsx maxBounds for Iligan City [minLng, minLat, maxLng, maxLat]
const ILIGAN_BBOX = {
  minLng: 124.08,
  minLat: 8.08,
  maxLng: 124.42,
  maxLat: 8.38,
};
const ILIGAN_BBOX_STR = `${ILIGAN_BBOX.minLng},${ILIGAN_BBOX.minLat},${ILIGAN_BBOX.maxLng},${ILIGAN_BBOX.maxLat}`;
const ILIGAN_CENTER = { lng: 124.243, lat: 8.228 };

/** Common Iligan City transit hubs & landmarks for instant 0ms matching */
export const ILIGAN_PRESET_PLACES: PresetPlace[] = [
  {
    id: "preset-msu-iit",
    name: "MSU-IIT",
    subtitle: "Andres Bonifacio Ave, Tibanga, Iligan City",
    coords: [124.24351, 8.24158],
    source: "preset",
    keywords: ["msu", "iit", "mindanao state university", "tibanga", "school"],
  },
  {
    id: "preset-robinsons",
    name: "Robinsons Place Iligan",
    subtitle: "Macapagal Ave, Tubod, Iligan City",
    coords: [124.2409, 8.2181],
    source: "preset",
    keywords: ["robinsons", "mall", "tubod", "macapagal"],
  },
  {
    id: "preset-gaisano",
    name: "Gaisano Mall Iligan",
    subtitle: "Roxas Ave / Villa Verde Rd, Poblacion, Iligan City",
    coords: [124.24139, 8.23075],
    source: "preset",
    keywords: ["gaisano", "mall", "poblacion", "roxas", "supermarket"],
  },
  {
    id: "preset-city-hospital",
    name: "Iligan City Hospital (GTLMH)",
    subtitle: "Pala-o, Iligan City",
    coords: [124.2545, 8.2267],
    source: "preset",
    keywords: ["hospital", "gtlmh", "gregorio lluch", "palao", "pala-o"],
  },
  {
    id: "preset-city-hall",
    name: "Iligan City Hall",
    subtitle: "Buhanginan Hill, Pala-o, Iligan City",
    coords: [124.25182, 8.22608],
    source: "preset",
    keywords: ["city hall", "buhanginan", "capitol", "government", "palao"],
  },
  {
    id: "preset-palao-market",
    name: "Pala-o Public Market",
    subtitle: "Pala-o, Iligan City",
    coords: [124.24311, 8.22709],
    source: "preset",
    keywords: ["palao", "pala-o", "market", "wet market", "merkado"],
  },
  {
    id: "preset-public-plaza",
    name: "Iligan City Public Plaza",
    subtitle: "Poblacion, Iligan City",
    coords: [124.24524, 8.22802],
    source: "preset",
    keywords: ["plaza", "poblacion", "cathedral", "st michael", "downtown"],
  },
  {
    id: "preset-tambo-terminal",
    name: "Eastbound Terminal (Tambo)",
    subtitle: "Integrated Bus & Jeepney Terminal, Tambo, Iligan City",
    coords: [124.26049, 8.24183],
    source: "preset",
    keywords: [
      "tambo",
      "eastbound",
      "northbound",
      "terminal",
      "bus",
      "hinaplanon",
    ],
  },
  {
    id: "preset-westbound-terminal",
    name: "Westbound / Southbound Terminal",
    subtitle: "Integrated Bus & Jeepney Terminal, Tubod / Camague",
    coords: [124.21627, 8.20729],
    source: "preset",
    keywords: [
      "westbound",
      "southbound",
      "terminal",
      "bus",
      "suarez",
      "camague",
    ],
  },
  {
    id: "preset-maria-cristina",
    name: "Maria Cristina Falls",
    subtitle: "Ditucalan / Maria Cristina, Iligan City",
    coords: [124.19506, 8.18323],
    source: "preset",
    keywords: ["falls", "maria cristina", "ditucalan", "npc", "natures park"],
  },
];

function isInsideIliganBbox(lng: number, lat: number): boolean {
  return (
    lng >= ILIGAN_BBOX.minLng &&
    lng <= ILIGAN_BBOX.maxLng &&
    lat >= ILIGAN_BBOX.minLat &&
    lat <= ILIGAN_BBOX.maxLat
  );
}

/** Supports manual "lng, lat" or "lat, lng" coordinate entry */
export function parseCoordinateInput(raw: string): [number, number] | null {
  const parts = raw.split(",").map((p) => Number(p.trim()));
  if (
    parts.length !== 2 ||
    parts.some((n) => !Number.isFinite(n)) ||
    raw.trim() === ""
  ) {
    return null;
  }
  const [a, b] = parts;
  // Auto-swap if entered as "lat, lng" (e.g., "8.2415, 124.2435")
  const coords: [number, number] =
    Math.abs(a) <= 90 && Math.abs(b) > 90 ? [b, a] : [a, b];

  if (Math.abs(coords[0]) > 180 || Math.abs(coords[1]) > 90) {
    return null;
  }
  return coords;
}

/** Instant local match against curated Iligan City transit stops */
export function filterLocalPlaces(query: string): PlaceSuggestion[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];

  return ILIGAN_PRESET_PLACES.filter((place) => {
    const haystack = [place.name, place.subtitle, ...place.keywords]
      .join(" ")
      .toLowerCase();
    return haystack.includes(normalized);
  })
    .slice(0, 4)
    .map(({ keywords: _keywords, ...rest }) => rest);
}

async function queryMapTiler(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  if (!MAPTILER_KEY) return [];

  const params = new URLSearchParams({
    key: MAPTILER_KEY,
    bbox: ILIGAN_BBOX_STR,
    proximity: `${ILIGAN_CENTER.lng},${ILIGAN_CENTER.lat}`,
    country: "ph",
    autocomplete: "true",
    fuzzyMatch: "true",
    limit: "6",
    language: "en",
  });

  const url = `https://api.maptiler.com/geocoding/${encodeURIComponent(
    query,
  )}.json?${params.toString()}`;

  const res = await fetch(url, { signal });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    features?: Array<{
      id?: string;
      text?: string;
      place_name?: string;
      center?: [number, number];
      geometry?: { coordinates?: [number, number] };
    }>;
  };

  const results: PlaceSuggestion[] = [];
  for (const feat of data.features ?? []) {
    const coords = feat.center ?? feat.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const [lng, lat] = coords;
    if (!isInsideIliganBbox(lng, lat)) continue;

    const name = feat.text?.trim() || feat.place_name?.split(",")[0]?.trim();
    if (!name) continue;

    const fullPlace = feat.place_name?.trim() || "Iligan City";
    const subtitle = fullPlace.toLowerCase().startsWith(name.toLowerCase())
      ? fullPlace.slice(name.length).replace(/^,\s*/, "") || "Iligan City"
      : fullPlace;

    results.push({
      id: `mt-${feat.id ?? `${lng}-${lat}`}`,
      name,
      subtitle,
      coords: [lng, lat],
      source: "maptiler",
    });
  }

  return results;
}

async function queryPhoton(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const params = new URLSearchParams({
    q: query,
    lat: String(ILIGAN_CENTER.lat),
    lon: String(ILIGAN_CENTER.lng),
    bbox: ILIGAN_BBOX_STR,
    limit: "6",
    lang: "en",
  });

  const url = `https://photon.komoot.io/api/?${params.toString()}`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];

  const data = (await res.json()) as {
    features?: Array<{
      geometry?: { coordinates?: [number, number] };
      properties?: {
        osm_id?: number;
        name?: string;
        street?: string;
        district?: string;
        locality?: string;
        city?: string;
        state?: string;
      };
    }>;
  };

  const results: PlaceSuggestion[] = [];
  for (const [idx, feat] of (data.features ?? []).entries()) {
    const coords = feat.geometry?.coordinates;
    if (!coords || coords.length < 2) continue;
    const [lng, lat] = coords;
    if (!isInsideIliganBbox(lng, lat)) continue;

    const p = feat.properties ?? {};
    const name = p.name?.trim() || p.street?.trim() || p.district?.trim();
    if (!name) continue;

    const subtitleParts = [
      p.street,
      p.district || p.locality,
      p.city || "Iligan City",
    ]
      .filter((part): part is string => Boolean(part && part.trim()))
      .filter((part) => part.toLowerCase() !== name.toLowerCase());

    results.push({
      id: `ph-${p.osm_id ?? idx}-${lng.toFixed(4)}-${lat.toFixed(4)}`,
      name,
      subtitle: subtitleParts.join(", ") || "Iligan City",
      coords: [lng, lat],
      source: "photon",
    });
  }

  return results;
}

function mergeUniquePlaces(
  primary: PlaceSuggestion[],
  secondary: PlaceSuggestion[],
  maxCount = 6,
): PlaceSuggestion[] {
  const merged: PlaceSuggestion[] = [...primary];

  for (const item of secondary) {
    if (merged.length >= maxCount) break;
    const normName = item.name.toLowerCase();
    const isDuplicate = merged.some((existing) => {
      const sameName = existing.name.toLowerCase() === normName;
      const veryClose =
        Math.abs(existing.coords[0] - item.coords[0]) < 0.0005 &&
        Math.abs(existing.coords[1] - item.coords[1]) < 0.0005;
      return sameName || veryClose;
    });
    if (!isDuplicate) {
      merged.push(item);
    }
  }

  return merged.slice(0, maxCount);
}

/**
 * Searches Iligan City locations using local transit presets + MapTiler
 * (with automatic Photon fallback when no MapTiler key or no results).
 */
export async function searchIliganPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<PlaceSuggestion[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return filterLocalPlaces(trimmed);

  const localMatches = filterLocalPlaces(trimmed);

  let remoteMatches: PlaceSuggestion[] = [];
  if (MAPTILER_KEY) {
    try {
      remoteMatches = await queryMapTiler(trimmed, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  // Fall back to Photon if MapTiler key is missing or returned nothing
  if (remoteMatches.length === 0) {
    try {
      remoteMatches = await queryPhoton(trimmed, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }

  return mergeUniquePlaces(localMatches, remoteMatches, 6);
}
