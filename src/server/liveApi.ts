import fs from 'node:fs';
import path from 'node:path';
import {GoogleGenAI, Type, type FunctionDeclaration} from '@google/genai';
import express, {type Request, type Response} from 'express';

export type CpcbCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

interface StationMeta {
  id: string;
  slug: string;
  name: string;
  lat: number;
  lon: number;
  aliases: string[];
}

const STATIONS: StationMeta[] = [
  {
    id: 'openmeteo:gachibowli',
    slug: 'gachibowli',
    name: 'Gachibowli',
    lat: 17.4401,
    lon: 78.3489,
    aliases: ['gachibowli', 'financial district', 'nanakramguda', 'kokapet', 'tellapur', 'narsingi', 'iiit'],
  },
  {
    id: 'openmeteo:hitec_city',
    slug: 'hitec_city',
    name: 'HITEC City',
    lat: 17.4435,
    lon: 78.3772,
    aliases: ['hitec city', 'hitech city', 'hi-tech city', 'madhapur', 'kondapur', 'mindspace', 'raidurg', 'durgam cheruvu', 'cyber towers'],
  },
  {
    id: 'openmeteo:jubilee_hills',
    slug: 'jubilee_hills',
    name: 'Jubilee Hills',
    lat: 17.4326,
    lon: 78.4071,
    aliases: ['jubilee hills', 'film nagar', 'yousufguda', 'kbr park', 'manikonda', 'shaikpet'],
  },
  {
    id: 'openmeteo:secunderabad',
    slug: 'secunderabad',
    name: 'Secunderabad',
    lat: 17.4399,
    lon: 78.4983,
    aliases: ['secunderabad', 'begumpet', 'marredpally', 'alwal', 'trimulgherry', 'tarnaka', 'paradise', 'sainikpuri'],
  },
  {
    id: 'openmeteo:banjara_hills',
    slug: 'banjara_hills',
    name: 'Banjara Hills',
    lat: 17.4156,
    lon: 78.4347,
    aliases: ['banjara hills', 'somajiguda', 'panjagutta', 'ameerpet', 'khairatabad', 'mehdipatnam', 'masab tank', 'hussain sagar', 'tank bund'],
  },
  {
    id: 'openmeteo:kukatpally',
    slug: 'kukatpally',
    name: 'Kukatpally',
    lat: 17.4948,
    lon: 78.3996,
    aliases: ['kukatpally', 'kphb', 'miyapur', 'bachupally', 'nizampet', 'moosapet', 'sanathnagar', 'balanagar', 'chandanagar', 'lingampally', 'pashamylaram'],
  },
  {
    id: 'openmeteo:uppal',
    slug: 'uppal',
    name: 'Uppal',
    lat: 17.4058,
    lon: 78.5591,
    aliases: ['uppal', 'habsiguda', 'nacharam', 'lb nagar', 'dilsukhnagar', 'nagole', 'boduppal', 'ghatkesar', 'ecill', 'ecil'],
  },
  {
    id: 'openmeteo:charminar',
    slug: 'charminar',
    name: 'Charminar',
    lat: 17.3616,
    lon: 78.4747,
    aliases: ['charminar', 'old city', 'zoo park', 'bahadurpura', 'abids', 'koti', 'nampally', 'malakpet', 'attapur', 'rajendranagar', 'shamshabad'],
  },
];

const INDIA_METRO_STATIONS: StationMeta[] = [
  {id: 'india:hyderabad', slug: 'hyderabad', name: 'Hyderabad', lat: 17.385, lon: 78.4867, aliases: ['hyderabad']},
  {id: 'india:new_delhi', slug: 'new_delhi', name: 'New Delhi', lat: 28.6139, lon: 77.209, aliases: ['delhi', 'new delhi', 'ncr']},
  {id: 'india:mumbai', slug: 'mumbai', name: 'Mumbai', lat: 19.076, lon: 72.8777, aliases: ['mumbai', 'bombay']},
  {id: 'india:bengaluru', slug: 'bengaluru', name: 'Bengaluru', lat: 12.9716, lon: 77.5946, aliases: ['bengaluru', 'bangalore']},
  {id: 'india:chennai', slug: 'chennai', name: 'Chennai', lat: 13.0827, lon: 80.2707, aliases: ['chennai', 'madras']},
  {id: 'india:kolkata', slug: 'kolkata', name: 'Kolkata', lat: 22.5726, lon: 88.3639, aliases: ['kolkata', 'calcutta']},
  {id: 'india:pune', slug: 'pune', name: 'Pune', lat: 18.5204, lon: 73.8567, aliases: ['pune']},
  {id: 'india:ahmedabad', slug: 'ahmedabad', name: 'Ahmedabad', lat: 23.0225, lon: 72.5714, aliases: ['ahmedabad']},
  {id: 'india:visakhapatnam', slug: 'visakhapatnam', name: 'Visakhapatnam', lat: 17.6868, lon: 83.2185, aliases: ['visakhapatnam', 'vizag']},
  {id: 'india:jaipur', slug: 'jaipur', name: 'Jaipur', lat: 26.9124, lon: 75.7873, aliases: ['jaipur']},
];

const GLOBAL_CITY_STATIONS: StationMeta[] = [
  {id: 'global:london', slug: 'london', name: 'London', lat: 51.5072, lon: -0.1276, aliases: ['london']},
  {id: 'global:new_york', slug: 'new_york', name: 'New York', lat: 40.7128, lon: -74.006, aliases: ['new york', 'nyc']},
  {id: 'global:tokyo', slug: 'tokyo', name: 'Tokyo', lat: 35.6762, lon: 139.6503, aliases: ['tokyo']},
  {id: 'global:singapore', slug: 'singapore', name: 'Singapore', lat: 1.3521, lon: 103.8198, aliases: ['singapore']},
  {id: 'global:paris', slug: 'paris', name: 'Paris', lat: 48.8566, lon: 2.3522, aliases: ['paris']},
  {id: 'global:dubai', slug: 'dubai', name: 'Dubai', lat: 25.2048, lon: 55.2708, aliases: ['dubai']},
  {id: 'global:sydney', slug: 'sydney', name: 'Sydney', lat: -33.8688, lon: 151.2093, aliases: ['sydney']},
  {id: 'global:los_angeles', slug: 'los_angeles', name: 'Los Angeles', lat: 34.0522, lon: -118.2437, aliases: ['los angeles', 'la']},
];

const ALL_PRESET_STATIONS: StationMeta[] = [
  ...STATIONS,
  ...INDIA_METRO_STATIONS.filter((s) => s.slug !== 'hyderabad'),
  ...GLOBAL_CITY_STATIONS,
];

const CPCB_BREAKPOINTS: ReadonlyArray<[number, number, number, number, CpcbCategory, string]> = [
  [0, 30, 0, 50, 'Good', '#009865'],
  [30, 60, 51, 100, 'Satisfactory', '#98CB4F'],
  [60, 90, 101, 200, 'Moderate', '#FFDE33'],
  [90, 120, 201, 300, 'Poor', '#FF9933'],
  [120, 250, 301, 400, 'Very Poor', '#CC0033'],
  [250, 500, 401, 500, 'Severe', '#7E0023'],
];

export function pm25ToCpcbAqi(pm25Raw: number): {aqi: number; category: CpcbCategory; color: string} {
  const pm25 = Math.max(0, Number.isFinite(pm25Raw) ? pm25Raw : 0);
  if (pm25 > 500) {
    return {aqi: 500, category: 'Severe', color: '#7E0023'};
  }
  for (const [cLo, cHi, iLo, iHi, category, color] of CPCB_BREAKPOINTS) {
    if (pm25 <= cHi) {
      const span = Math.max(cHi - cLo, 1e-6);
      const aqi = Math.round(((iHi - iLo) / span) * (pm25 - cLo) + iLo);
      return {aqi: Math.max(0, Math.min(500, aqi)), category, color};
    }
  }
  return {aqi: 500, category: 'Severe', color: '#7E0023'};
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({length: m + 1}, () => Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i += 1) dp[i][0] = i;
  for (let j = 0; j <= n; j += 1) dp[0][j] = j;
  for (let i = 1; i <= m; i += 1) {
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length, 1);
  return 1 - levenshtein(a, b) / maxLen;
}

function resolveLocality(query: string): {
  matched: StationMeta | null;
  displayLocality: string;
  suggestions: string[];
} {
  const q = query.trim().toLowerCase();
  if (!q || q === 'hyderabad' || q === 'hyd') {
    return {matched: STATIONS[0], displayLocality: 'Gachibowli', suggestions: []};
  }

  for (const st of STATIONS) {
    if (st.name.toLowerCase() === q || st.slug === q) {
      return {matched: st, displayLocality: st.name, suggestions: []};
    }
    for (const alias of st.aliases) {
      if (alias === q) {
        const pretty = query.trim().replace(/\b\w/g, (c) => c.toUpperCase());
        return {matched: st, displayLocality: pretty, suggestions: []};
      }
    }
  }

  const scored: Array<{station: StationMeta; label: string; score: number}> = [];
  for (const st of STATIONS) {
    scored.push({station: st, label: st.name, score: similarity(q, st.name.toLowerCase())});
    for (const alias of st.aliases) {
      let s = similarity(q, alias);
      if (alias.includes(q) || q.includes(alias)) s = Math.max(s, 0.82);
      scored.push({station: st, label: st.name, score: s});
    }
  }
  scored.sort((a, b) => b.score - a.score);

  if (scored[0] && scored[0].score >= 0.62) {
    return {matched: scored[0].station, displayLocality: scored[0].station.name, suggestions: []};
  }

  const uniqueSuggestions: string[] = [];
  for (const item of scored) {
    if (!uniqueSuggestions.includes(item.label)) {
      uniqueSuggestions.push(item.label);
    }
    if (uniqueSuggestions.length >= 4) break;
  }
  return {matched: null, displayLocality: query, suggestions: uniqueSuggestions};
}

interface GeocodeResultItem {
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lon: number;
  displayName: string;
  regionTag: string;
}

const GEOCODE_CACHE = new Map<string, {fetchedAtMs: number; items: GeocodeResultItem[]}>();
const REVERSE_CACHE = new Map<string, {fetchedAtMs: number; label: string}>();

function parseCoordinateQuery(query: string): {lat: number; lon: number; label?: string} | null {
  const trimmed = query.trim();
  // Match "gps:17.4401,78.3489" or "gps:17.4401,78.3489|My Place" or "17.4401, 78.3489"
  const gpsMatch = trimmed.match(
    /^(?:gps:)?\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)(?:\s*\|\s*(.+))?$/i,
  );
  if (!gpsMatch) return null;
  const lat = Number(gpsMatch[1]);
  const lon = Number(gpsMatch[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  return {
    lat: Number(lat.toFixed(4)),
    lon: Number(lon.toFixed(4)),
    label: gpsMatch[3]?.trim() || undefined,
  };
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

async function reverseGeocodeCoords(lat: number, lon: number): Promise<string> {
  const key = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  const cached = REVERSE_CACHE.get(key);
  if (cached && Date.now() - cached.fetchedAtMs < 24 * 3600 * 1000) {
    return cached.label;
  }

  // Fast check against Hyderabad monitoring stations within 4 km
  let nearestHyd: {st: StationMeta; dist: number} | null = null;
  for (const st of STATIONS) {
    const dist = haversineKm(lat, lon, st.lat, st.lon);
    if (!nearestHyd || dist < nearestHyd.dist) {
      nearestHyd = {st, dist};
    }
  }

  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=14&accept-language=en`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: {'User-Agent': 'AirSense-AirQualityAlmanac/1.0'},
    });
    if (res.ok) {
      const json = (await res.json()) as {
        address?: {
          suburb?: string;
          neighbourhood?: string;
          city_district?: string;
          town?: string;
          city?: string;
          state?: string;
          country?: string;
        };
      };
      const addr = json.address;
      const area = addr?.suburb || addr?.neighbourhood || addr?.city_district || addr?.town;
      const city = addr?.city || addr?.town || addr?.state;
      const parts = [area, city && city !== area ? city : undefined].filter(Boolean);
      if (parts.length > 0) {
        const label = parts.join(', ');
        REVERSE_CACHE.set(key, {fetchedAtMs: Date.now(), label});
        return label;
      }
    }
  } catch {
    // Fall back gracefully below
  }

  const fallback =
    nearestHyd && nearestHyd.dist <= 18
      ? `${nearestHyd.st.name} (GPS)`
      : `GPS (${lat.toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'})`;
  REVERSE_CACHE.set(key, {fetchedAtMs: Date.now(), label: fallback});
  return fallback;
}

async function searchGlobalLocations(query: string): Promise<GeocodeResultItem[]> {
  const clean = query.trim();
  const qLower = clean.toLowerCase();

  // Always include matching preset Hyderabad, India & Global stations first
  const presetMatches: GeocodeResultItem[] = [];
  if (!clean) {
    for (const st of STATIONS) {
      presetMatches.push({
        name: st.name,
        admin1: 'Telangana',
        country: 'India',
        lat: st.lat,
        lon: st.lon,
        displayName: `${st.name}, Hyderabad`,
        regionTag: 'Hyderabad Grid',
      });
    }
    return presetMatches;
  }

  for (const st of ALL_PRESET_STATIONS) {
    const matched =
      st.name.toLowerCase().includes(qLower) ||
      st.aliases.some((a) => a.includes(qLower) || qLower.includes(a));
    if (matched) {
      const isHyd = st.id.startsWith('openmeteo:');
      const isIndia = st.id.startsWith('india:');
      presetMatches.push({
        name: st.name,
        admin1: isHyd ? 'Hyderabad' : isIndia ? 'India' : undefined,
        country: isHyd || isIndia ? 'India' : undefined,
        lat: st.lat,
        lon: st.lon,
        displayName: isHyd ? `${st.name}, Hyderabad` : st.name,
        regionTag: isHyd ? 'Hyderabad Grid' : isIndia ? 'India Metro' : 'Global City',
      });
    }
  }

  if (clean.length < 2) {
    return presetMatches.slice(0, 8);
  }

  const cached = GEOCODE_CACHE.get(qLower);
  let remoteItems: GeocodeResultItem[] = [];
  if (cached && Date.now() - cached.fetchedAtMs < 60 * 60 * 1000) {
    remoteItems = cached.items;
  } else {
    try {
      const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(clean)}&count=6&language=en&format=json`;
      const res = await fetch(url, {signal: AbortSignal.timeout(6000)});
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{
            name: string;
            admin1?: string;
            country?: string;
            latitude: number;
            longitude: number;
          }>;
        };
        remoteItems = (json.results ?? []).map((r) => {
          const parts = [r.name, r.admin1, r.country].filter(Boolean);
          return {
            name: r.name,
            admin1: r.admin1,
            country: r.country,
            lat: Number(r.latitude.toFixed(4)),
            lon: Number(r.longitude.toFixed(4)),
            displayName: parts.join(', '),
            regionTag: r.country || 'Global',
          };
        });
        GEOCODE_CACHE.set(qLower, {fetchedAtMs: Date.now(), items: remoteItems});
      }
    } catch {
      remoteItems = [];
    }
  }

  const seen = new Set<string>();
  const combined: GeocodeResultItem[] = [];
  for (const item of [...presetMatches, ...remoteItems]) {
    const dedupeKey = `${item.name.toLowerCase()}|${item.lat.toFixed(1)},${item.lon.toFixed(1)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    combined.push(item);
    if (combined.length >= 10) break;
  }
  return combined;
}

async function resolveLocationAsync(
  query: string,
  explicitLat?: number,
  explicitLon?: number,
): Promise<{
  matched: StationMeta | null;
  displayLocality: string;
  suggestions: string[];
  isGps?: boolean;
}> {
  if (
    typeof explicitLat === 'number' &&
    typeof explicitLon === 'number' &&
    Number.isFinite(explicitLat) &&
    Number.isFinite(explicitLon) &&
    Math.abs(explicitLat) <= 90 &&
    Math.abs(explicitLon) <= 180
  ) {
    const lat = Number(explicitLat.toFixed(4));
    const lon = Number(explicitLon.toFixed(4));
    const label = await reverseGeocodeCoords(lat, lon);
    return {
      matched: {
        id: `gps:${lat},${lon}`,
        slug: `gps_${lat}_${lon}`,
        name: label,
        lat,
        lon,
        aliases: [],
      },
      displayLocality: label,
      suggestions: [],
      isGps: true,
    };
  }

  const coord = parseCoordinateQuery(query);
  if (coord) {
    const label = coord.label || (await reverseGeocodeCoords(coord.lat, coord.lon));
    return {
      matched: {
        id: `gps:${coord.lat},${coord.lon}`,
        slug: `gps_${coord.lat}_${coord.lon}`,
        name: label,
        lat: coord.lat,
        lon: coord.lon,
        aliases: [],
      },
      displayLocality: label,
      suggestions: [],
      isGps: true,
    };
  }

  // 1. Check Hyderabad stations (fast local match)
  const qLower = query.trim().toLowerCase();
  const hydDirect = resolveLocality(query);
  if (hydDirect.matched) {
    return hydDirect;
  }

  // 2. Check India Metro & Global City preset stations
  for (const st of [...INDIA_METRO_STATIONS, ...GLOBAL_CITY_STATIONS]) {
    if (st.name.toLowerCase() === qLower || st.aliases.includes(qLower)) {
      return {matched: st, displayLocality: st.name, suggestions: []};
    }
  }

  // 3. Resolve ANY location worldwide via Open-Meteo Geocoding API
  const globalMatches = await searchGlobalLocations(query);
  if (globalMatches.length > 0) {
    const top = globalMatches[0];
    return {
      matched: {
        id: `geo:${top.lat.toFixed(3)},${top.lon.toFixed(3)}`,
        slug: top.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        name: top.displayName,
        lat: top.lat,
        lon: top.lon,
        aliases: [],
      },
      displayLocality: top.displayName,
      suggestions: [],
    };
  }

  return hydDirect;
}

interface HourlyAqRow {
  ts_utc: string;
  ts_ms: number;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
}

interface HourlyMetRow {
  ts_ms: number;
  wind_speed_kmh: number | null;
  wind_dir_deg: number | null;
  boundary_layer_m: number | null;
  temp_c: number | null;
  rh_pct: number | null;
}

interface StationCacheEntry {
  fetchedAtMs: number;
  rows: HourlyAqRow[];
}

interface MetCacheEntry {
  fetchedAtMs: number;
  byTsMs: Map<number, HourlyMetRow>;
  rows: HourlyMetRow[];
}

const AQ_CACHE = new Map<string, StationCacheEntry>();
const MET_CACHE = new Map<string, MetCacheEntry>();
const CACHE_TTL_MS = 10 * 60 * 1000;

async function fetchOpenMeteoStation(station: StationMeta): Promise<HourlyAqRow[]> {
  const cached = AQ_CACHE.get(station.id);
  if (cached && Date.now() - cached.fetchedAtMs < CACHE_TTL_MS) {
    return cached.rows;
  }

  const url =
    `https://air-quality-api.open-meteo.com/v1/air-quality` +
    `?latitude=${station.lat}&longitude=${station.lon}` +
    `&hourly=pm2_5,pm10,nitrogen_dioxide,ozone` +
    `&past_days=30&forecast_days=3&timezone=UTC`;

  const res = await fetch(url, {signal: AbortSignal.timeout(12_000)});
  if (!res.ok) {
    if (cached) return cached.rows;
    throw new Error(`Open-Meteo Air Quality request failed (${res.status})`);
  }

  const json = (await res.json()) as {
    hourly?: {
      time?: string[];
      pm2_5?: Array<number | null>;
      pm10?: Array<number | null>;
      nitrogen_dioxide?: Array<number | null>;
      ozone?: Array<number | null>;
    };
  };

  const times = json.hourly?.time ?? [];
  const pm25s = json.hourly?.pm2_5 ?? [];
  const pm10s = json.hourly?.pm10 ?? [];
  const no2s = json.hourly?.nitrogen_dioxide ?? [];
  const o3s = json.hourly?.ozone ?? [];

  const rows: HourlyAqRow[] = [];
  for (let i = 0; i < times.length; i += 1) {
    const rawTime = times[i];
    const iso = rawTime.endsWith('Z') ? rawTime : `${rawTime}:00Z`;
    const tsMs = Date.parse(iso);
    if (Number.isNaN(tsMs)) continue;
    const pm25 = typeof pm25s[i] === 'number' && pm25s[i]! >= 0 && pm25s[i]! <= 1000 ? pm25s[i]! : null;
    rows.push({
      ts_utc: new Date(tsMs).toISOString(),
      ts_ms: tsMs,
      pm25,
      pm10: typeof pm10s[i] === 'number' && pm10s[i]! >= 0 ? pm10s[i]! : null,
      no2: typeof no2s[i] === 'number' && no2s[i]! >= 0 ? no2s[i]! : null,
      o3: typeof o3s[i] === 'number' && o3s[i]! >= 0 ? o3s[i]! : null,
    });
  }

  AQ_CACHE.set(station.id, {fetchedAtMs: Date.now(), rows});
  return rows;
}

async function fetchOpenMeteoWeather(station: StationMeta): Promise<MetCacheEntry> {
  const cached = MET_CACHE.get(station.id);
  if (cached && Date.now() - cached.fetchedAtMs < CACHE_TTL_MS) {
    return cached;
  }

  const url =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${station.lat}&longitude=${station.lon}` +
    `&hourly=temperature_2m,relative_humidity_2m,wind_speed_10m,wind_direction_10m,boundary_layer_height` +
    `&past_days=2&forecast_days=3&timezone=UTC`;

  try {
    const res = await fetch(url, {signal: AbortSignal.timeout(10_000)});
    if (!res.ok) {
      if (cached) return cached;
      return {fetchedAtMs: Date.now(), byTsMs: new Map(), rows: []};
    }

    const json = (await res.json()) as {
      hourly?: {
        time?: string[];
        temperature_2m?: Array<number | null>;
        relative_humidity_2m?: Array<number | null>;
        wind_speed_10m?: Array<number | null>;
        wind_direction_10m?: Array<number | null>;
        boundary_layer_height?: Array<number | null>;
      };
    };

    const times = json.hourly?.time ?? [];
    const temps = json.hourly?.temperature_2m ?? [];
    const rhs = json.hourly?.relative_humidity_2m ?? [];
    const wspds = json.hourly?.wind_speed_10m ?? [];
    const wdirs = json.hourly?.wind_direction_10m ?? [];
    const blhs = json.hourly?.boundary_layer_height ?? [];

    const byTsMs = new Map<number, HourlyMetRow>();
    const rows: HourlyMetRow[] = [];
    for (let i = 0; i < times.length; i += 1) {
      const rawTime = times[i];
      const iso = rawTime.endsWith('Z') ? rawTime : `${rawTime}:00Z`;
      const tsMs = Date.parse(iso);
      if (Number.isNaN(tsMs)) continue;
      const row: HourlyMetRow = {
        ts_ms: tsMs,
        temp_c: typeof temps[i] === 'number' ? temps[i]! : null,
        rh_pct: typeof rhs[i] === 'number' ? rhs[i]! : null,
        wind_speed_kmh: typeof wspds[i] === 'number' ? wspds[i]! : null,
        wind_dir_deg: typeof wdirs[i] === 'number' ? wdirs[i]! : null,
        boundary_layer_m: typeof blhs[i] === 'number' ? blhs[i]! : null,
      };
      byTsMs.set(tsMs, row);
      rows.push(row);
    }

    const entry: MetCacheEntry = {fetchedAtMs: Date.now(), byTsMs, rows};
    MET_CACHE.set(station.id, entry);
    return entry;
  } catch {
    if (cached) return cached;
    return {fetchedAtMs: Date.now(), byTsMs: new Map(), rows: []};
  }
}

function classifyInversionRisk(
  blh: number | null,
  windSpeedKmh: number | null,
  istHour: number,
): 'Low' | 'Moderate' | 'High' {
  const isNocturnal = istHour >= 19 || istHour <= 7;
  if (blh !== null) {
    if (blh < 350 || (blh < 500 && (windSpeedKmh ?? 10) < 7)) return 'High';
    if (blh < 800 || (isNocturnal && (windSpeedKmh ?? 10) < 10)) return 'Moderate';
    return 'Low';
  }
  if (isNocturnal && (windSpeedKmh ?? 8) < 8) return 'High';
  if (isNocturnal) return 'Moderate';
  return 'Low';
}

function degToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function formatIstShort(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function istHourOf(iso: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  return Number.isFinite(h) ? h % 24 : 12;
}

async function computeCurrentAqi(location: string, lat?: number, lon?: number) {
  const resolved = await resolveLocationAsync(location, lat, lon);
  if (!resolved.matched) {
    return {
      error: 422 as const,
      detail: {
        message: `Could not locate '${location}'. Try another city, neighborhood, or enable GPS.`,
        suggestions: resolved.suggestions,
      },
    };
  }

  const st = resolved.matched;
  const rows = await fetchOpenMeteoStation(st);
  const nowMs = Date.now();
  const observed = rows.filter((r) => r.ts_ms <= nowMs && r.pm25 !== null);
  const latest = observed[observed.length - 1] ?? rows.find((r) => r.pm25 !== null);
  if (!latest || latest.pm25 === null) {
    return {error: 404 as const, detail: `No recent PM2.5 readings found for ${st.name}.`};
  }

  const cpcb = pm25ToCpcbAqi(latest.pm25);
  const trend24h = observed.slice(-24).map((r) => ({
    ts_utc: r.ts_utc,
    pm25: r.pm25,
    pm10: r.pm10,
    no2: r.no2,
    o3: r.o3,
    aqi: r.pm25 !== null ? pm25ToCpcbAqi(r.pm25).aqi : null,
  }));
  const stale = nowMs - latest.ts_ms > 3 * 3600 * 1000;

  return {
    data: {
      locality: resolved.displayLocality,
      station_id: st.id,
      station_name: resolved.isGps
        ? `Live GPS Coordinates (${st.lat.toFixed(3)}, ${st.lon.toFixed(3)})`
        : `${st.name} Atmospheric Grid`,
      lat: st.lat,
      lon: st.lon,
      aqi: cpcb.aqi,
      category: cpcb.category,
      color: cpcb.color,
      pm25: Number(latest.pm25.toFixed(1)),
      pm10: latest.pm10 !== null ? Number(latest.pm10.toFixed(1)) : null,
      no2: latest.no2 !== null ? Number(latest.no2.toFixed(1)) : null,
      o3: latest.o3 !== null ? Number(latest.o3.toFixed(1)) : null,
      as_of: latest.ts_utc,
      source: resolved.isGps ? 'open-meteo-aq (live GPS)' : 'open-meteo-aq (global grid)',
      stale,
      trend_24h: trend24h,
    },
  };
}

async function computeForecast(location: string, hoursRaw = 48) {
  const hours = Math.max(6, Math.min(72, Math.round(hoursRaw)));
  const resolved = await resolveLocationAsync(location);
  if (!resolved.matched) {
    return {
      error: 422 as const,
      detail: {
        message: `Could not locate '${location}'. Try another city, neighborhood, or enable GPS.`,
        suggestions: resolved.suggestions,
      },
    };
  }
  const st = resolved.matched;
  const [rows, met] = await Promise.all([
    fetchOpenMeteoStation(st),
    fetchOpenMeteoWeather(st),
  ]);
  const nowMs = Date.now();
  const future = rows.filter((r) => r.ts_ms > nowMs && r.pm25 !== null).slice(0, hours);
  const observed = rows.filter((r) => r.ts_ms <= nowMs && r.pm25 !== null);
  const latest = observed[observed.length - 1];
  const stale = !latest || nowMs - latest.ts_ms > 3 * 3600 * 1000;

  const points = future.map((r, idx) => {
    const pm = Number((r.pm25 ?? 0).toFixed(1));
    const cpcb = pm25ToCpcbAqi(pm);
    const metRow = met.byTsMs.get(r.ts_ms);
    const istHr = istHourOf(r.ts_utc);
    const inversionRisk = classifyInversionRisk(
      metRow?.boundary_layer_m ?? null,
      metRow?.wind_speed_kmh ?? null,
      istHr,
    );
    const horizonHours = idx + 1;
    // Physics-aware P10/P90 uncertainty: widens with lead time and thermal inversion/calm wind
    const leadFactor = 0.08 + 0.032 * Math.sqrt(horizonHours);
    const inversionMultiplier =
      inversionRisk === 'High' ? 1.45 : inversionRisk === 'Moderate' ? 1.15 : 0.85;
    const relHalfWidth = Math.min(0.42, leadFactor * inversionMultiplier);
    const pm10Bound = Number(Math.max(2, pm * (1 - relHalfWidth * 0.85)).toFixed(1));
    const pm90Bound = Number(Math.min(500, pm * (1 + relHalfWidth * 1.15)).toFixed(1));
    const aqiP10 = pm25ToCpcbAqi(pm10Bound).aqi;
    const aqiP90 = pm25ToCpcbAqi(pm90Bound).aqi;
    const spread = aqiP90 - aqiP10;
    const confidenceLabel: 'High' | 'Moderate' | 'Volatile' =
      spread <= 26 && inversionRisk !== 'High'
        ? 'High'
        : spread <= 52
          ? 'Moderate'
          : 'Volatile';

    return {
      target_ts: r.ts_utc,
      pm25_pred: pm,
      pm25_p10: pm10Bound,
      pm25_p90: pm90Bound,
      aqi: cpcb.aqi,
      aqi_p10: aqiP10,
      aqi_p90: aqiP90,
      o3_pred: r.o3 !== null ? Number(r.o3.toFixed(1)) : null,
      wind_speed_kmh:
        metRow?.wind_speed_kmh !== null && metRow?.wind_speed_kmh !== undefined
          ? Number(metRow.wind_speed_kmh.toFixed(1))
          : null,
      wind_dir_deg:
        metRow?.wind_dir_deg !== null && metRow?.wind_dir_deg !== undefined
          ? Math.round(metRow.wind_dir_deg)
          : null,
      boundary_layer_m:
        metRow?.boundary_layer_m !== null && metRow?.boundary_layer_m !== undefined
          ? Math.round(metRow.boundary_layer_m)
          : null,
      confidence_label: confidenceLabel,
      inversion_risk: inversionRisk,
      category: cpcb.category,
      color: cpcb.color,
    };
  });

  return {
    data: {
      locality: resolved.displayLocality,
      station_id: st.id,
      station_name: `${st.name} Monitoring Grid`,
      lat: st.lat,
      lon: st.lon,
      hours: points.length,
      as_of: latest?.ts_utc ?? new Date().toISOString(),
      source: 'open-meteo-aq-forecast',
      stale,
      model_version: 'v0.2.0-probabilistic',
      points,
    },
  };
}

function formatIstDateKey(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(iso));
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function formatIstDayLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function isIstWeekend(iso: string): boolean {
  const wd = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(new Date(iso));
  return wd === 'Sat' || wd === 'Sun';
}

async function computeHistory(location: string, daysRaw = 7) {
  const days = Math.max(1, Math.min(30, Math.round(daysRaw)));
  const resolved = await resolveLocationAsync(location);
  if (!resolved.matched) {
    return {
      error: 422 as const,
      detail: {
        message: `Could not locate '${location}'. Try another city, neighborhood, or enable GPS.`,
        suggestions: resolved.suggestions,
      },
    };
  }

  const st = resolved.matched;
  const rows = await fetchOpenMeteoStation(st);
  const nowMs = Date.now();
  const cutoffMs = nowMs - days * 24 * 3600 * 1000;
  const observed = rows.filter(
    (r) => r.ts_ms <= nowMs && r.ts_ms >= cutoffMs && r.pm25 !== null,
  );
  const latest = observed[observed.length - 1];
  const stale = !latest || nowMs - latest.ts_ms > 3 * 3600 * 1000;

  const hourly = observed.map((r) => {
    const pm = Number((r.pm25 ?? 0).toFixed(1));
    const cpcb = pm25ToCpcbAqi(pm);
    return {
      ts_utc: r.ts_utc,
      pm25: pm,
      aqi: cpcb.aqi,
      category: cpcb.category,
      color: cpcb.color,
    };
  });

  const dayBuckets = new Map<
    string,
    {label: string; aqis: number[]; pm25s: number[]}
  >();
  const weekdayByHour: number[][] = Array.from({length: 24}, () => []);
  const weekendByHour: number[][] = Array.from({length: 24}, () => []);

  for (const pt of hourly) {
    const key = formatIstDateKey(pt.ts_utc);
    let bucket = dayBuckets.get(key);
    if (!bucket) {
      bucket = {label: formatIstDayLabel(pt.ts_utc), aqis: [], pm25s: []};
      dayBuckets.set(key, bucket);
    }
    bucket.aqis.push(pt.aqi);
    bucket.pm25s.push(pt.pm25);

    const hr = istHourOf(pt.ts_utc);
    if (isIstWeekend(pt.ts_utc)) {
      weekendByHour[hr].push(pt.aqi);
    } else {
      weekdayByHour[hr].push(pt.aqi);
    }
  }

  const daily = Array.from(dayBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-days)
    .map(([dateIst, bucket]) => {
      const meanPm =
        bucket.pm25s.reduce((acc, v) => acc + v, 0) / Math.max(bucket.pm25s.length, 1);
      const meanAqi = Math.round(
        bucket.aqis.reduce((acc, v) => acc + v, 0) / Math.max(bucket.aqis.length, 1),
      );
      const minAqi = Math.min(...bucket.aqis);
      const maxAqi = Math.max(...bucket.aqis);
      const cpcb = pm25ToCpcbAqi(meanPm);
      return {
        date_ist: dateIst,
        label: bucket.label,
        mean_aqi: meanAqi,
        min_aqi: minAqi,
        max_aqi: maxAqi,
        mean_pm25: Number(meanPm.toFixed(1)),
        category: cpcb.category,
        color: cpcb.color,
        sample_count: bucket.aqis.length,
      };
    });

  let goodOrSatisfactoryDays = 0;
  let moderateDays = 0;
  let poorPlusDays = 0;
  let longestCleanStreak = 0;
  let runningStreak = 0;
  for (const d of daily) {
    if (d.mean_aqi <= 100) {
      goodOrSatisfactoryDays += 1;
      runningStreak += 1;
      if (runningStreak > longestCleanStreak) longestCleanStreak = runningStreak;
    } else {
      runningStreak = 0;
      if (d.mean_aqi <= 200) moderateDays += 1;
      else poorPlusDays += 1;
    }
  }
  const currentCleanStreak = runningStreak;

  const diurnalComparison = Array.from({length: 24}, (_, hr) => {
    const wdArr = weekdayByHour[hr];
    const weArr = weekendByHour[hr];
    const wdMean =
      wdArr.length > 0 ? Math.round(wdArr.reduce((a, b) => a + b, 0) / wdArr.length) : null;
    const weMean =
      weArr.length > 0 ? Math.round(weArr.reduce((a, b) => a + b, 0) / weArr.length) : null;
    return {
      hour_ist: hr,
      label: `${String(hr).padStart(2, '0')}:00`,
      weekday_aqi: wdMean,
      weekend_aqi: weMean,
      delta: wdMean !== null && weMean !== null ? wdMean - weMean : null,
    };
  });

  const allAqis = hourly.map((h) => h.aqi);
  const meanAqi =
    allAqis.length > 0
      ? Math.round(allAqis.reduce((acc, v) => acc + v, 0) / allAqis.length)
      : null;
  const minAqi = allAqis.length > 0 ? Math.min(...allAqis) : null;
  const maxAqi = allAqis.length > 0 ? Math.max(...allAqis) : null;

  const cleanestDay =
    daily.length > 0
      ? daily.reduce((best, cur) => (cur.mean_aqi < best.mean_aqi ? cur : best), daily[0])
      : null;
  const peakDay =
    daily.length > 0
      ? daily.reduce((worst, cur) => (cur.max_aqi > worst.max_aqi ? cur : worst), daily[0])
      : null;

  return {
    data: {
      locality: resolved.displayLocality,
      station_id: st.id,
      station_name: `${st.name} Monitoring Grid`,
      days,
      as_of: latest?.ts_utc ?? new Date().toISOString(),
      source: 'open-meteo-aq-history',
      stale,
      hourly,
      daily,
      streaks: {
        good_or_satisfactory_days: goodOrSatisfactoryDays,
        moderate_days: moderateDays,
        poor_plus_days: poorPlusDays,
        longest_clean_streak: longestCleanStreak,
        current_clean_streak: currentCleanStreak,
      },
      diurnal_comparison: diurnalComparison,
      summary: {
        mean_aqi: meanAqi,
        min_aqi: minAqi,
        max_aqi: maxAqi,
        cleanest_day_label: cleanestDay?.label ?? null,
        cleanest_day_aqi: cleanestDay?.mean_aqi ?? null,
        peak_day_label: peakDay?.label ?? null,
        peak_day_aqi: peakDay?.max_aqi ?? null,
      },
    },
  };
}

const INDUSTRIAL_CORRIDORS = [
  {
    id: 'corridor:patancheru',
    name: 'Patancheru Industrial Area',
    type: 'Pharmaceutical & Chemical IDA',
    lat: 17.5326,
    lon: 78.2648,
  },
  {
    id: 'corridor:jeedimetla',
    name: 'Jeedimetla / Balanagar IDA',
    type: 'Manufacturing & Logistics Belt',
    lat: 17.5162,
    lon: 78.4426,
  },
  {
    id: 'corridor:nacharam',
    name: 'Nacharam / Mallapur IDA',
    type: 'Industrial & Foundry Zone',
    lat: 17.4342,
    lon: 78.5674,
  },
] as const;

function destinationPoint(lat: number, lon: number, bearingDeg: number, distKm: number) {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distKm / 111.32) * Math.cos(rad);
  const dLon = (distKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(rad);
  return {
    lat: Number((lat + dLat).toFixed(4)),
    lon: Number((lon + dLon).toFixed(4)),
  };
}

function bearingBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(dLon) * Math.cos((lat2 * Math.PI) / 180);
  const x =
    Math.cos((lat1 * Math.PI) / 180) * Math.sin((lat2 * Math.PI) / 180) -
    Math.sin((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.cos(dLon);
  return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
}

async function computeDispersion() {
  const nowMs = Date.now();
  const stationVectors = await Promise.all(
    STATIONS.map(async (st) => {
      const [aqRows, met] = await Promise.all([
        fetchOpenMeteoStation(st),
        fetchOpenMeteoWeather(st),
      ]);
      const latestAq = aqRows.filter((r) => r.ts_ms <= nowMs && r.pm25 !== null).slice(-1)[0];
      const latestMet = met.rows.filter((r) => r.ts_ms <= nowMs && r.wind_speed_kmh !== null).slice(-1)[0];
      const recent24Met = met.rows.filter(
        (r) => r.ts_ms <= nowMs && r.ts_ms >= nowMs - 24 * 3600 * 1000 && r.wind_dir_deg !== null,
      );

      const windSpeed = latestMet?.wind_speed_kmh ?? 8.5;
      const windFromDeg = latestMet?.wind_dir_deg ?? 295;
      const blowToDeg = (windFromDeg + 180) % 360;
      const blh = latestMet?.boundary_layer_m ?? 650;
      const istHr = istHourOf(new Date(nowMs).toISOString());
      const inversionRisk = classifyInversionRisk(blh, windSpeed, istHr);
      const endPt = destinationPoint(st.lat, st.lon, blowToDeg, Math.max(2.2, Math.min(8, windSpeed * 0.45)));
      const aqi = latestAq?.pm25 !== null && latestAq?.pm25 !== undefined ? pm25ToCpcbAqi(latestAq.pm25).aqi : null;

      return {
        station_id: st.id,
        name: st.name,
        lat: st.lat,
        lon: st.lon,
        vector_end_lat: endPt.lat,
        vector_end_lon: endPt.lon,
        wind_speed_kmh: Number(windSpeed.toFixed(1)),
        wind_from_deg: Math.round(windFromDeg),
        wind_from_cardinal: degToCardinal(windFromDeg),
        blow_to_deg: Math.round(blowToDeg),
        blow_to_cardinal: degToCardinal(blowToDeg),
        boundary_layer_m: Math.round(blh),
        temp_c: latestMet?.temp_c !== null && latestMet?.temp_c !== undefined ? Number(latestMet.temp_c.toFixed(1)) : null,
        rh_pct: latestMet?.rh_pct !== null && latestMet?.rh_pct !== undefined ? Math.round(latestMet.rh_pct) : null,
        inversion_risk: inversionRisk,
        aqi,
        recent24Met,
      };
    }),
  );

  // Aggregate 8-direction wind rose across citywide last-24h observations
  const sectors = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const sectorCounts = new Map<string, {count: number; speedSum: number}>(
    sectors.map((s) => [s, {count: 0, speedSum: 0}]),
  );
  let totalSamples = 0;
  for (const sv of stationVectors) {
    for (const m of sv.recent24Met) {
      if (m.wind_dir_deg === null) continue;
      const sec = degToCardinal(m.wind_dir_deg);
      const entry = sectorCounts.get(sec)!;
      entry.count += 1;
      entry.speedSum += m.wind_speed_kmh ?? 0;
      totalSamples += 1;
    }
  }
  const windRose = sectors.map((sector) => {
    const entry = sectorCounts.get(sector)!;
    return {
      direction: sector,
      frequency_pct: totalSamples > 0 ? Math.round((entry.count / totalSamples) * 100) : 0,
      avg_speed_kmh: entry.count > 0 ? Number((entry.speedSum / entry.count).toFixed(1)) : 0,
    };
  });

  // Dominant city wind
  const meanWindSpeed =
    stationVectors.reduce((acc, s) => acc + s.wind_speed_kmh, 0) / Math.max(stationVectors.length, 1);
  const dominantFrom = stationVectors[0]?.wind_from_deg ?? 295;
  const dominantBlowTo = (dominantFrom + 180) % 360;
  const meanBlh = Math.round(
    stationVectors.reduce((acc, s) => acc + s.boundary_layer_m, 0) / Math.max(stationVectors.length, 1),
  );
  const cityInversionRisk = classifyInversionRisk(
    meanBlh,
    meanWindSpeed,
    istHourOf(new Date(nowMs).toISOString()),
  );

  // Compute industrial corridor downwind plumes, thermal inversion trapping zones & affected residential stations
  const corridors = INDUSTRIAL_CORRIDORS.map((c) => {
    const nearestStation = stationVectors.reduce((best, cur) => {
      const dCur = Math.hypot(cur.lat - c.lat, cur.lon - c.lon);
      const dBest = Math.hypot(best.lat - c.lat, best.lon - c.lon);
      return dCur < dBest ? cur : best;
    }, stationVectors[0]);

    const localWindSpeed = nearestStation?.wind_speed_kmh ?? meanWindSpeed;
    const localBlowTo = nearestStation?.blow_to_deg ?? dominantBlowTo;
    const localWindFromCard = nearestStation?.wind_from_cardinal ?? degToCardinal(dominantFrom);
    const localBlh = nearestStation?.boundary_layer_m ?? meanBlh;
    const localInversionRisk = classifyInversionRisk(
      localBlh,
      localWindSpeed,
      istHourOf(new Date(nowMs).toISOString()),
    );

    const plumeKm = Math.max(7, Math.min(18, localWindSpeed * 1.15));
    const leftEdge = destinationPoint(c.lat, c.lon, (localBlowTo - 18 + 360) % 360, plumeKm);
    const centerTip = destinationPoint(c.lat, c.lon, localBlowTo, plumeKm * 1.08);
    const rightEdge = destinationPoint(c.lat, c.lon, (localBlowTo + 18) % 360, plumeKm);

    const downwindStations = STATIONS.filter((st) => {
      const brg = bearingBetween(c.lat, c.lon, st.lat, st.lon);
      const diff = Math.abs(((brg - localBlowTo + 540) % 360) - 180);
      return diff <= 38;
    }).map((st) => st.name);

    const trappingRadiusKm =
      localInversionRisk === 'High'
        ? Number(Math.max(5.0, Math.min(7.2, 7.6 - localWindSpeed * 0.25)).toFixed(1))
        : localInversionRisk === 'Moderate'
          ? 4.2
          : 2.8;

    const trappingNote =
      localInversionRisk === 'High'
        ? `Shallow ${localBlh} m boundary cap with ${localWindSpeed.toFixed(1)} km/h ${localWindFromCard} drift traps industrial particulates within ~${trappingRadiusKm} km.`
        : localInversionRisk === 'Moderate'
          ? `Moderate vertical mixing (${localBlh} m BLH); watch for evening pooling along downwind arterial zones.`
          : `Active vertical mixing (${localBlh} m BLH) with ${localWindSpeed.toFixed(1)} km/h ventilation limits ground-level stagnation.`;

    return {
      ...c,
      plume_polygon: [
        [c.lat, c.lon],
        [leftEdge.lat, leftEdge.lon],
        [centerTip.lat, centerTip.lon],
        [rightEdge.lat, rightEdge.lon],
      ],
      downwind_stations: downwindStations,
      boundary_layer_m: localBlh,
      wind_speed_kmh: Number(localWindSpeed.toFixed(1)),
      wind_from_cardinal: localWindFromCard,
      blow_to_deg: Math.round(localBlowTo),
      inversion_risk: localInversionRisk,
      trapping_radius_km: trappingRadiusKm,
      trapping_note: trappingNote,
    };
  });

  return {
    as_of: new Date(nowMs).toISOString(),
    city_summary: {
      mean_wind_speed_kmh: Number(meanWindSpeed.toFixed(1)),
      dominant_wind_from_deg: Math.round(dominantFrom),
      dominant_wind_from_cardinal: degToCardinal(dominantFrom),
      dominant_blow_to_cardinal: degToCardinal(dominantBlowTo),
      mean_boundary_layer_m: meanBlh,
      inversion_risk: cityInversionRisk,
      explanation:
        cityInversionRisk === 'High'
          ? `Shallow boundary layer (${meanBlh} m) and calm ${degToCardinal(dominantFrom)} winds (${meanWindSpeed.toFixed(1)} km/h) trap PM2.5 near street level.`
          : `Winds from ${degToCardinal(dominantFrom)} (${meanWindSpeed.toFixed(1)} km/h) carry plumes toward ${degToCardinal(dominantBlowTo)} with a ${meanBlh} m mixing layer.`,
    },
    wind_rose: windRose,
    stations: stationVectors.map(({recent24Met: _ignored, ...rest}) => rest),
    corridors,
  };
}

async function computeBestTime(location: string, activity = 'run', daylightOnly = true) {
  const fc = await computeForecast(location, 48);
  if ('error' in fc) return fc;

  const durationHours = activity === 'run' || activity === 'kids' ? 2 : 1;
  const pts = fc.data.points;
  const candidates: Array<{
    start_ts: string;
    end_ts: string;
    start_ist: string;
    end_ist: string;
    duration_minutes: number;
    mean_aqi: number;
    mean_pm25: number;
    category: CpcbCategory;
    color: string;
    verdict: string;
  }> = [];

  for (let i = 0; i <= pts.length - durationHours; i += 1) {
    const slice = pts.slice(i, i + durationHours);
    if (daylightOnly) {
      const h = istHourOf(slice[0].target_ts);
      if (h < 6 || h > 19) continue;
    }
    const meanPm = slice.reduce((acc, p) => acc + p.pm25_pred, 0) / slice.length;
    const cpcb = pm25ToCpcbAqi(meanPm);
    const startMs = Date.parse(slice[0].target_ts);
    const endIso = new Date(startMs + durationHours * 3600 * 1000).toISOString();
    const verdict =
      cpcb.aqi <= 50
        ? `Ideal for ${activity}`
        : cpcb.aqi <= 100
          ? `Comfortable for ${activity}`
          : cpcb.aqi <= 150
            ? `Acceptable; moderate exertion`
            : `Elevated PM2.5; shorten duration`;
    candidates.push({
      start_ts: slice[0].target_ts,
      end_ts: endIso,
      start_ist: formatIstShort(slice[0].target_ts),
      end_ist: formatIstShort(endIso),
      duration_minutes: durationHours * 60,
      mean_aqi: cpcb.aqi,
      mean_pm25: Number(meanPm.toFixed(1)),
      category: cpcb.category,
      color: cpcb.color,
      verdict,
    });
  }

  candidates.sort((a, b) => a.mean_pm25 - b.mean_pm25);
  const picked: typeof candidates = [];
  for (const c of candidates) {
    const startMs = Date.parse(c.start_ts);
    const overlaps = picked.some((p) => Math.abs(Date.parse(p.start_ts) - startMs) < 3 * 3600 * 1000);
    if (!overlaps) picked.push(c);
    if (picked.length >= 3) break;
  }

  return {
    data: {
      locality: fc.data.locality,
      activity,
      daylight_only: daylightOnly,
      as_of: fc.data.as_of,
      source: fc.data.source,
      stale: fc.data.stale,
      windows: picked,
    },
  };
}

function computeHealthAdvice(profile: string, aqi: number) {
  const safeAqi = Math.max(0, Math.min(500, Math.round(aqi)));
  let category: CpcbCategory = 'Severe';
  let color = '#7E0023';
  for (const [, , iLo, iHi, cat, col] of CPCB_BREAKPOINTS) {
    if (safeAqi >= iLo && safeAqi <= iHi) {
      category = cat;
      color = col;
      break;
    }
  }
  if (safeAqi === 0) {
    category = 'Good';
    color = '#009865';
  }

  const sensitive = ['asthma', 'child', 'elderly', 'pregnant'].includes(profile);
  const athletic = profile === 'runner';

  let verdict: string;
  let summary: string;
  let actions: string[];

  if (safeAqi <= 50) {
    verdict = 'Safe for all outdoor activities';
    summary = 'Air quality meets CPCB Good thresholds with minimal particulate health risk.';
    actions = [
      'Normal outdoor workouts, commuting, and play are safe without restrictions.',
      'Natural cross-ventilation indoors is beneficial.',
    ];
  } else if (safeAqi <= 100) {
    verdict = sensitive ? 'Generally safe; monitor sensitive airways' : 'Safe for outdoor activity';
    summary =
      'CPCB Satisfactory band. Fine particulate levels are low-to-moderate and comfortable for most residents.';
    actions = sensitive
      ? [
          'Keep quick-relief inhaler or prescribed medication accessible if asthmatic.',
          'Prefer tree-lined parks away from peak arterial traffic corridors.',
        ]
      : [
          'Outdoor running, walking, and cycling can proceed normally.',
          'Choose lower-traffic routes during evening rush hour (18:00–21:00 IST).',
        ];
  } else if (safeAqi <= 200) {
    verdict =
      sensitive || athletic
        ? 'Limit prolonged outdoor exertion'
        : 'Moderate air; reduce heavy exertion near traffic';
    summary =
      'CPCB Moderate band. Elevated PM2.5 can irritate airways during deep breathing or prolonged exposure.';
    actions = [
      athletic
        ? 'Shift high-intensity intervals to the lowest-PM2.5 window or move indoors.'
        : 'Schedule outdoor errands during mid-afternoon dispersion windows (12:00–16:00 IST).',
      sensitive
        ? 'Wear a well-fitted N95/FFP2 respirator along busy roads and shorten outdoor time.'
        : 'Close windows facing arterial roads during morning and late-evening inversion hours.',
    ];
  } else if (safeAqi <= 300) {
    verdict = 'Avoid prolonged outdoor exposure';
    summary =
      'CPCB Poor band. High fine particulate concentration increases cardiopulmonary strain across groups.';
    actions = [
      'Move workouts, runs, and children’s play indoors.',
      'Use an N95/KN95 mask for unavoidable commutes and run HEPA air filtration indoors.',
      'Monitor for cough, wheezing, or unusual fatigue.',
    ];
  } else {
    verdict = 'Stay indoors; high particulate hazard';
    summary =
      'CPCB Very Poor to Severe levels. Fine particulate exposure poses acute respiratory and cardiovascular risks.';
    actions = [
      'Cancel all outdoor exercise and keep windows tightly sealed.',
      'Run HEPA filtration continuously in living and sleeping rooms.',
      'Wear a tight-fitting N95 respirator if stepping outside is unavoidable.',
    ];
  }

  return {
    profile,
    aqi: safeAqi,
    category,
    color,
    verdict,
    summary,
    actions,
    disclaimer:
      'Guidance follows CPCB National AQI bands and WHO Global Air Quality Guidelines; consult a physician for medical advice.',
    sources: ['CPCB National Air Quality Index (India)', 'WHO Global Air Quality Guidelines (2021)'],
    as_of: new Date().toISOString(),
  };
}

interface SubRecord {
  id: number;
  chat_id: string;
  locality: string;
  threshold: number;
  last_alert_at: string | null;
  active: boolean;
  created_at: string;
}

const SUBS_FILE = path.resolve(process.cwd(), 'airsense', 'backend', 'subscriptions.json');
let memorySubs: SubRecord[] = [];
let nextSubId = 1;

function loadSubs(): SubRecord[] {
  if (memorySubs.length > 0) return memorySubs;
  try {
    if (fs.existsSync(SUBS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf-8')) as SubRecord[];
      if (Array.isArray(parsed)) {
        memorySubs = parsed;
        nextSubId = parsed.reduce((m, s) => Math.max(m, s.id), 0) + 1;
      }
    }
  } catch {
    // Keep memory store
  }
  return memorySubs;
}

function saveSubs(items: SubRecord[]): void {
  memorySubs = items;
  try {
    fs.mkdirSync(path.dirname(SUBS_FILE), {recursive: true});
    fs.writeFileSync(SUBS_FILE, JSON.stringify(items, null, 2), 'utf-8');
  } catch {
    // Ignore disk write failure in read-only env
  }
}

interface ChatHistoryTurn {
  role: 'user' | 'model';
  text: string;
}

const SESSION_MEMORY = new Map<string, ChatHistoryTurn[]>();

function writeSse(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

const TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_aqi',
    description: 'Fetch current CPCB AQI, PM2.5, PM10, NO2, O3, and 24-hour trend for a Hyderabad locality.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {type: Type.STRING, description: 'Hyderabad locality name (e.g., Gachibowli, Jubilee Hills)'},
      },
      required: ['location'],
    },
  },
  {
    name: 'get_forecast',
    description: 'Fetch hourly PM2.5 and CPCB AQI forecast for a Hyderabad locality up to 48 hours ahead.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {type: Type.STRING, description: 'Hyderabad locality name'},
        hours: {type: Type.INTEGER, description: 'Number of forecast hours (6 to 48)'},
      },
      required: ['location'],
    },
  },
  {
    name: 'best_time_window',
    description: 'Find the cleanest upcoming outdoor time windows (IST) for an activity in a Hyderabad locality.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        location: {type: Type.STRING, description: 'Hyderabad locality name'},
        activity: {type: Type.STRING, description: 'Activity: run, walk, kids, or commute'},
        daylight_only: {type: Type.BOOLEAN, description: 'Restrict windows to 6 AM - 7 PM IST'},
      },
      required: ['location'],
    },
  },
  {
    name: 'get_health_advice',
    description: 'Get CPCB/WHO health guidance for a specific health profile and numeric AQI value.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        profile: {type: Type.STRING, description: 'general, runner, asthma, child, elderly, or pregnant'},
        aqi: {type: Type.INTEGER, description: 'Numeric CPCB AQI value (0-500)'},
      },
      required: ['profile', 'aqi'],
    },
  },
];

async function executeAgentTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{
  result: Record<string, unknown>;
  stale: boolean;
  locality?: string;
  chartPoints?: Array<{target_ts: string; pm25_pred: number; aqi: number; category: string; color: string}>;
}> {
  if (name === 'get_aqi') {
    const loc = String(args.location || 'Gachibowli');
    const out = await computeCurrentAqi(loc);
    if ('error' in out) return {result: {error: out.detail}, stale: false, locality: loc};
    return {result: out.data, stale: out.data.stale, locality: out.data.locality};
  }
  if (name === 'get_forecast') {
    const loc = String(args.location || 'Gachibowli');
    const hrs = Number(args.hours || 48);
    const out = await computeForecast(loc, Number.isFinite(hrs) ? hrs : 48);
    if ('error' in out) return {result: {error: out.detail}, stale: false, locality: loc};
    return {
      result: {
        locality: out.data.locality,
        hours: out.data.hours,
        as_of: out.data.as_of,
        stale: out.data.stale,
        min_aqi: Math.min(...out.data.points.map((p) => p.aqi)),
        max_aqi: Math.max(...out.data.points.map((p) => p.aqi)),
        sample_points: out.data.points.filter((_, idx) => idx % 3 === 0).slice(0, 12),
      },
      stale: out.data.stale,
      locality: out.data.locality,
      chartPoints: out.data.points,
    };
  }
  if (name === 'best_time_window') {
    const loc = String(args.location || 'Gachibowli');
    const act = String(args.activity || 'run');
    const dl = args.daylight_only !== undefined ? Boolean(args.daylight_only) : true;
    const out = await computeBestTime(loc, act, dl);
    if ('error' in out) return {result: {error: out.detail}, stale: false, locality: loc};
    return {result: out.data, stale: out.data.stale, locality: out.data.locality};
  }
  if (name === 'get_health_advice') {
    const profile = String(args.profile || 'general');
    const aqi = Number(args.aqi || 80);
    return {result: computeHealthAdvice(profile, aqi), stale: false};
  }
  return {result: {error: `Unknown tool: ${name}`}, stale: false};
}

function inferLocalityFromMessage(message: string): string {
  const lower = message.toLowerCase();
  for (const st of STATIONS) {
    if (lower.includes(st.name.toLowerCase())) return st.name;
    for (const alias of st.aliases) {
      if (lower.includes(alias)) return st.name;
    }
  }
  return 'Gachibowli';
}

function inferActivityFromMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('kid') || lower.includes('child') || lower.includes('play')) return 'kids';
  if (lower.includes('walk') || lower.includes('stroll')) return 'walk';
  if (lower.includes('commut') || lower.includes('bike') || lower.includes('drive')) return 'commute';
  return 'run';
}

function inferProfileFromMessage(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('asthma') || lower.includes('inhaler') || lower.includes('bronch')) return 'asthma';
  if (lower.includes('kid') || lower.includes('child')) return 'child';
  if (lower.includes('elder') || lower.includes('senior') || lower.includes('65')) return 'elderly';
  if (lower.includes('pregnan')) return 'pregnant';
  if (lower.includes('run') || lower.includes('jog') || lower.includes('marathon')) return 'runner';
  return 'general';
}

export function createLiveApiRouter(): express.Router {
  const router = express.Router();
  router.use(express.json());

  router.get('/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      version: 'v0.1.0-live',
      as_of: new Date().toISOString(),
    });
  });

  router.get('/aqi', async (req: Request, res: Response) => {
    const location = String(req.query.location || 'Gachibowli');
    try {
      const out = await computeCurrentAqi(location);
      if ('error' in out && typeof out.error === 'number') {
        res.status(out.error).json({detail: out.detail});
        return;
      }
      if ('data' in out) {
        if (out.data.stale) res.setHeader('X-AirSense-Stale', 'true');
        res.json(out.data);
      }
    } catch (err) {
      res.status(502).json({detail: err instanceof Error ? err.message : 'Failed to fetch live AQI'});
    }
  });

  router.get('/forecast', async (req: Request, res: Response) => {
    const location = String(req.query.location || 'Gachibowli');
    const hours = Number(req.query.hours || 48);
    try {
      const out = await computeForecast(location, Number.isFinite(hours) ? hours : 48);
      if ('error' in out && typeof out.error === 'number') {
        res.status(out.error).json({detail: out.detail});
        return;
      }
      if ('data' in out) {
        if (out.data.stale) res.setHeader('X-AirSense-Stale', 'true');
        res.json(out.data);
      }
    } catch (err) {
      res.status(502).json({detail: err instanceof Error ? err.message : 'Failed to fetch forecast'});
    }
  });

  router.get('/history', async (req: Request, res: Response) => {
    const location = String(req.query.location || 'Gachibowli');
    const days = Number(req.query.days || 7);
    try {
      const out = await computeHistory(location, Number.isFinite(days) ? days : 7);
      if ('error' in out && typeof out.error === 'number') {
        res.status(out.error).json({detail: out.detail});
        return;
      }
      if ('data' in out) {
        if (out.data.stale) res.setHeader('X-AirSense-Stale', 'true');
        res.json(out.data);
      }
    } catch (err) {
      res.status(502).json({
        detail: err instanceof Error ? err.message : 'Failed to fetch historical AQI',
      });
    }
  });

  router.get('/dispersion', async (_req: Request, res: Response) => {
    try {
      const data = await computeDispersion();
      res.json(data);
    } catch (err) {
      res.status(502).json({
        detail: err instanceof Error ? err.message : 'Failed to compute wind dispersion',
      });
    }
  });

  router.get('/best-time', async (req: Request, res: Response) => {
    const location = String(req.query.location || 'Gachibowli');
    const activity = String(req.query.activity || 'run');
    const daylight = String(req.query.daylight ?? 'true') !== 'false';
    try {
      const out = await computeBestTime(location, activity, daylight);
      if ('error' in out && typeof out.error === 'number') {
        res.status(out.error).json({detail: out.detail});
        return;
      }
      if ('data' in out) {
        if (out.data.stale) res.setHeader('X-AirSense-Stale', 'true');
        res.json(out.data);
      }
    } catch (err) {
      res.status(502).json({detail: err instanceof Error ? err.message : 'Failed to compute best time'});
    }
  });

  router.get('/locations/search', async (req: Request, res: Response) => {
    const q = String(req.query.q || '').trim();
    try {
      const results = await searchGlobalLocations(q);
      res.json({query: q, results});
    } catch (err) {
      res.status(502).json({
        detail: err instanceof Error ? err.message : 'Failed to search locations',
      });
    }
  });

  router.get('/locations/reverse', async (req: Request, res: Response) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      res.status(422).json({detail: 'Valid numeric lat and lon query parameters are required.'});
      return;
    }
    try {
      const label = await reverseGeocodeCoords(lat, lon);
      const aqiRes = await computeCurrentAqi(`gps:${lat.toFixed(4)},${lon.toFixed(4)}`, lat, lon);
      if ('error' in aqiRes && aqiRes.error) {
        res.status(aqiRes.error).json({detail: aqiRes.detail});
        return;
      }
      if (!('data' in aqiRes) || !aqiRes.data) {
        res.status(502).json({detail: 'Unable to compute air quality for these GPS coordinates.'});
        return;
      }
      const met = await fetchOpenMeteoWeather({
        id: `gps:${lat.toFixed(4)},${lon.toFixed(4)}`,
        slug: 'gps',
        name: label,
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        aliases: [],
      });
      const nowMs = Date.now();
      const latestMet = met.rows
        .filter((r) => r.ts_ms <= nowMs && r.wind_speed_kmh !== null)
        .slice(-1)[0];
      const windSpeed =
        latestMet?.wind_speed_kmh !== null && latestMet?.wind_speed_kmh !== undefined
          ? Number(latestMet.wind_speed_kmh.toFixed(1))
          : null;
      const blh =
        latestMet?.boundary_layer_m !== null && latestMet?.boundary_layer_m !== undefined
          ? Math.round(latestMet.boundary_layer_m)
          : null;

      res.json({
        label,
        location_token: `gps:${lat.toFixed(4)},${lon.toFixed(4)}|${label}`,
        lat: Number(lat.toFixed(4)),
        lon: Number(lon.toFixed(4)),
        aqi: aqiRes.data.aqi,
        category: aqiRes.data.category,
        color: aqiRes.data.color,
        pm25: aqiRes.data.pm25,
        pm10: aqiRes.data.pm10,
        no2: aqiRes.data.no2,
        o3: aqiRes.data.o3,
        wind_speed_kmh: windSpeed,
        wind_from_cardinal:
          latestMet?.wind_dir_deg !== null && latestMet?.wind_dir_deg !== undefined
            ? degToCardinal(latestMet.wind_dir_deg)
            : null,
        boundary_layer_m: blh,
        temp_c:
          latestMet?.temp_c !== null && latestMet?.temp_c !== undefined
            ? Number(latestMet.temp_c.toFixed(1))
            : null,
        inversion_risk: classifyInversionRisk(blh, windSpeed, istHourOf(aqiRes.data.as_of)),
        as_of: aqiRes.data.as_of,
      });
    } catch (err) {
      res.status(502).json({
        detail: err instanceof Error ? err.message : 'Failed to evaluate GPS air quality',
      });
    }
  });

  router.get('/stations', async (req: Request, res: Response) => {
    const scope = String(req.query.scope || 'hyderabad').toLowerCase();
    const gpsLat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const gpsLon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;

    let targetStations: StationMeta[] = STATIONS;
    if (scope === 'india') targetStations = INDIA_METRO_STATIONS;
    else if (scope === 'global') targetStations = GLOBAL_CITY_STATIONS;
    else if (scope === 'all') targetStations = ALL_PRESET_STATIONS;

    try {
      const stationList = [...targetStations];
      if (
        Number.isFinite(gpsLat) &&
        Number.isFinite(gpsLon) &&
        Math.abs(gpsLat) <= 90 &&
        Math.abs(gpsLon) <= 180
      ) {
        const gpsLabel = await reverseGeocodeCoords(gpsLat, gpsLon);
        stationList.unshift({
          id: `gps:${gpsLat.toFixed(4)},${gpsLon.toFixed(4)}`,
          slug: 'gps_current',
          name: `${gpsLabel} (Your GPS)`,
          lat: Number(gpsLat.toFixed(4)),
          lon: Number(gpsLon.toFixed(4)),
          aliases: [],
        });
      }

      const results = await Promise.all(
        stationList.map(async (st) => {
          try {
            const [rows, met] = await Promise.all([
              fetchOpenMeteoStation(st),
              fetchOpenMeteoWeather(st),
            ]);
            const nowMs = Date.now();
            const observed = rows.filter((r) => r.ts_ms <= nowMs && r.pm25 !== null);
            const latest = observed[observed.length - 1];
            const latestMet = met.rows
              .filter((r) => r.ts_ms <= nowMs && r.wind_speed_kmh !== null)
              .slice(-1)[0];

            if (!latest || latest.pm25 === null) {
              return {
                id: st.id,
                name: st.name,
                lat: st.lat,
                lon: st.lon,
                source: 'open-meteo-aq',
                latest_aqi: null,
                latest_category: null,
                latest_color: null,
                latest_pm25: null,
                latest_pm10: null,
                latest_no2: null,
                latest_o3: null,
                dominant_pollutant: null,
                aqi_delta_3h: null,
                min_24h_aqi: null,
                max_24h_aqi: null,
                sparkline_12h: [] as number[],
                wind_speed_kmh: null,
                wind_from_cardinal: null,
                boundary_layer_m: null,
                temp_c: null,
                rh_pct: null,
                inversion_risk: null,
                as_of: null,
                stale: true,
              };
            }
            const cpcb = pm25ToCpcbAqi(latest.pm25);
            const past24 = observed.filter((r) => r.ts_ms >= nowMs - 24 * 3600 * 1000);
            const past24Aqis = past24
              .filter((r) => r.pm25 !== null)
              .map((r) => pm25ToCpcbAqi(r.pm25!).aqi);
            const threeHrsAgo = observed.length >= 4 ? observed[observed.length - 4] : observed[0];
            const aqiDelta3h =
              threeHrsAgo && threeHrsAgo.pm25 !== null
                ? cpcb.aqi - pm25ToCpcbAqi(threeHrsAgo.pm25).aqi
                : 0;

            const pm25Val = Number(latest.pm25.toFixed(1));
            const pm10Val = latest.pm10 !== null ? Number(latest.pm10.toFixed(1)) : null;
            const no2Val = latest.no2 !== null ? Number(latest.no2.toFixed(1)) : null;
            const o3Val = latest.o3 !== null ? Number(latest.o3.toFixed(1)) : null;

            // Normalized ratio against CPCB 24h / 8h standards to identify dominant pollutant
            const ratios: Array<{name: string; ratio: number}> = [
              {name: 'PM2.5', ratio: pm25Val / 60},
              ...(pm10Val !== null ? [{name: 'PM10', ratio: pm10Val / 100}] : []),
              ...(no2Val !== null ? [{name: 'NO₂', ratio: no2Val / 80}] : []),
              ...(o3Val !== null ? [{name: 'O₃', ratio: o3Val / 100}] : []),
            ];
            ratios.sort((a, b) => b.ratio - a.ratio);
            const dominantPollutant = ratios[0]?.name ?? 'PM2.5';

            const windSpeed =
              latestMet?.wind_speed_kmh !== null && latestMet?.wind_speed_kmh !== undefined
                ? Number(latestMet.wind_speed_kmh.toFixed(1))
                : null;
            const windFromCard =
              latestMet?.wind_dir_deg !== null && latestMet?.wind_dir_deg !== undefined
                ? degToCardinal(latestMet.wind_dir_deg)
                : null;
            const blh =
              latestMet?.boundary_layer_m !== null && latestMet?.boundary_layer_m !== undefined
                ? Math.round(latestMet.boundary_layer_m)
                : null;
            const inversionRisk = classifyInversionRisk(blh, windSpeed, istHourOf(latest.ts_utc));

            return {
              id: st.id,
              name: st.name,
              lat: st.lat,
              lon: st.lon,
              source: 'open-meteo-aq',
              latest_aqi: cpcb.aqi,
              latest_category: cpcb.category,
              latest_color: cpcb.color,
              latest_pm25: pm25Val,
              latest_pm10: pm10Val,
              latest_no2: no2Val,
              latest_o3: o3Val,
              dominant_pollutant: dominantPollutant,
              aqi_delta_3h: aqiDelta3h,
              min_24h_aqi: past24Aqis.length > 0 ? Math.min(...past24Aqis) : cpcb.aqi,
              max_24h_aqi: past24Aqis.length > 0 ? Math.max(...past24Aqis) : cpcb.aqi,
              sparkline_12h: past24Aqis.slice(-12),
              wind_speed_kmh: windSpeed,
              wind_from_cardinal: windFromCard,
              boundary_layer_m: blh,
              temp_c:
                latestMet?.temp_c !== null && latestMet?.temp_c !== undefined
                  ? Number(latestMet.temp_c.toFixed(1))
                  : null,
              rh_pct:
                latestMet?.rh_pct !== null && latestMet?.rh_pct !== undefined
                  ? Math.round(latestMet.rh_pct)
                  : null,
              inversion_risk: inversionRisk,
              as_of: latest.ts_utc,
              stale: nowMs - latest.ts_ms > 3 * 3600 * 1000,
            };
          } catch {
            return {
              id: st.id,
              name: st.name,
              lat: st.lat,
              lon: st.lon,
              source: 'open-meteo-aq',
              latest_aqi: null,
              latest_category: null,
              latest_color: null,
              latest_pm25: null,
              latest_pm10: null,
              latest_no2: null,
              latest_o3: null,
              dominant_pollutant: null,
              aqi_delta_3h: null,
              min_24h_aqi: null,
              max_24h_aqi: null,
              sparkline_12h: [] as number[],
              wind_speed_kmh: null,
              wind_from_cardinal: null,
              boundary_layer_m: null,
              temp_c: null,
              rh_pct: null,
              inversion_risk: null,
              as_of: null,
              stale: true,
            };
          }
        }),
      );

      const valid = results.filter((s) => s.latest_aqi !== null);
      const sortedByAqi = [...valid].sort((a, b) => (a.latest_aqi ?? 0) - (b.latest_aqi ?? 0));
      const cityMeanAqi =
        valid.length > 0
          ? Math.round(valid.reduce((acc, s) => acc + (s.latest_aqi ?? 0), 0) / valid.length)
          : null;
      const goodSatCount = valid.filter((s) => (s.latest_aqi ?? 0) <= 100).length;
      const moderateCount = valid.filter(
        (s) => (s.latest_aqi ?? 0) > 100 && (s.latest_aqi ?? 0) <= 200,
      ).length;
      const poorPlusCount = valid.filter((s) => (s.latest_aqi ?? 0) > 200).length;

      res.json({
        stations: results,
        city_report: {
          city_mean_aqi: cityMeanAqi,
          active_count: valid.length,
          total_count: results.length,
          cleanest_locality: sortedByAqi[0]?.name ?? null,
          cleanest_aqi: sortedByAqi[0]?.latest_aqi ?? null,
          worst_locality: sortedByAqi[sortedByAqi.length - 1]?.name ?? null,
          worst_aqi: sortedByAqi[sortedByAqi.length - 1]?.latest_aqi ?? null,
          good_or_satisfactory_count: goodSatCount,
          moderate_count: moderateCount,
          poor_plus_count: poorPlusCount,
        },
        as_of: new Date().toISOString(),
        source: 'open-meteo-aq',
      });
    } catch (err) {
      res.status(502).json({detail: err instanceof Error ? err.message : 'Failed to load stations'});
    }
  });

  router.post('/advice', (req: Request, res: Response) => {
    const body = (req.body || {}) as {profile?: string; aqi?: number};
    const profile = String(body.profile || 'general');
    const aqi = Number(body.aqi ?? 80);
    res.json(computeHealthAdvice(profile, Number.isFinite(aqi) ? aqi : 80));
  });

  router.get('/subscribe', (req: Request, res: Response) => {
    const chatId = req.query.chat_id ? String(req.query.chat_id).trim() : '';
    const all = loadSubs();
    const filtered = chatId ? all.filter((s) => s.chat_id === chatId) : all;
    res.json({subscriptions: filtered, as_of: new Date().toISOString()});
  });

  router.post('/subscribe', (req: Request, res: Response) => {
    const body = (req.body || {}) as {chat_id?: string; locality?: string; threshold?: number};
    const chatId = String(body.chat_id || '').trim();
    const localityRaw = String(body.locality || '').trim();
    const threshold = Number(body.threshold ?? 150);

    if (!chatId) {
      res.status(422).json({detail: 'Telegram chat_id is required.'});
      return;
    }
    const resolved = resolveLocality(localityRaw);
    if (!resolved.matched) {
      res.status(422).json({
        detail: {
          message: `Unknown Hyderabad locality '${localityRaw}'.`,
          suggestions: resolved.suggestions,
        },
      });
      return;
    }

    const subs = loadSubs();
    const record: SubRecord = {
      id: nextSubId++,
      chat_id: chatId,
      locality: resolved.displayLocality,
      threshold: Math.max(50, Math.min(400, Math.round(Number.isFinite(threshold) ? threshold : 150))),
      last_alert_at: null,
      active: true,
      created_at: new Date().toISOString(),
    };
    subs.unshift(record);
    saveSubs(subs);
    res.status(201).json(record);
  });

  router.patch('/subscribe/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const body = (req.body || {}) as {active?: boolean};
    const subs = loadSubs();
    const item = subs.find((s) => s.id === id);
    if (!item) {
      res.status(404).json({detail: 'Subscription not found.'});
      return;
    }
    if (typeof body.active === 'boolean') item.active = body.active;
    saveSubs(subs);
    res.json(item);
  });

  router.delete('/subscribe/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    const subs = loadSubs();
    const idx = subs.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({detail: 'Subscription not found.'});
      return;
    }
    subs.splice(idx, 1);
    saveSubs(subs);
    res.json({deleted: true, id});
  });

  router.get('/insights', (_req: Request, res: Response) => {
    const artifactsDir = path.resolve(process.cwd(), 'airsense', 'backend', 'artifacts');
    const metricsPath = path.join(artifactsDir, 'metrics.json');
    if (!fs.existsSync(metricsPath)) {
      res.status(404).json({
        detail: 'Model training artifacts not generated yet. Run `python -m airsense.ml.train` in airsense/backend.',
      });
      return;
    }
    const metrics = JSON.parse(fs.readFileSync(metricsPath, 'utf-8')) as Record<string, unknown>;
    const evalPath = path.join(artifactsDir, 'agent_eval.json');
    const agentEval = fs.existsSync(evalPath)
      ? (JSON.parse(fs.readFileSync(evalPath, 'utf-8')) as Record<string, unknown>)
      : null;
    res.json({
      metrics,
      agent_eval: agentEval,
      as_of: new Date().toISOString(),
    });
  });

  router.get('/plots/:filename', (req: Request, res: Response) => {
    const safeName = path.basename(String(req.params.filename || ''));
    const plotPath = path.resolve(process.cwd(), 'airsense', 'backend', 'artifacts', 'plots', safeName);
    if (!fs.existsSync(plotPath)) {
      res.status(404).json({detail: 'Plot not found.'});
      return;
    }
    res.sendFile(plotPath);
  });

  router.post('/chat', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {message?: string; session_id?: string};
    const message = String(body.message || '').trim();
    const sessionId = String(body.session_id || 'default');

    if (!message) {
      res.status(422).json({detail: 'Message cannot be empty.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    let anyStale = false;

    try {
      if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
        const ai = new GoogleGenAI({apiKey});
        const history = SESSION_MEMORY.get(sessionId) ?? [];
        const contents: Array<Record<string, unknown>> = [
          ...history.slice(-10).map((turn) => ({
            role: turn.role,
            parts: [{text: turn.text}],
          })),
          {role: 'user', parts: [{text: message}]},
        ];

        const systemInstruction =
          'You are AirSense, a Hyderabad urban air quality assistant. ' +
          'NEVER invent or estimate any AQI, PM2.5, pollutant, or time-window number from memory. ' +
          'ALWAYS call the provided tools (`get_aqi`, `get_forecast`, `best_time_window`, `get_health_advice`) first. ' +
          'Report times in IST and cite CPCB AQI categories clearly and concisely.';

        let finalReply = '';
        for (let step = 0; step < 5; step += 1) {
          const response = await ai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: contents as never,
            config: {
              systemInstruction,
              temperature: 0.2,
              tools: [{functionDeclarations: TOOL_DECLARATIONS}],
            },
          });

          const calls = response.functionCalls;
          if (!calls || calls.length === 0) {
            finalReply = response.text || 'I could not synthesize a response from the tool outputs.';
            break;
          }

          contents.push({
            role: 'model',
            parts: calls.map((c) => ({functionCall: {name: c.name, args: c.args}})),
          });

          const responseParts: Array<Record<string, unknown>> = [];
          for (const call of calls) {
            const t0 = Date.now();
            const toolName = call.name || 'get_aqi';
            const toolArgs = (call.args || {}) as Record<string, unknown>;
            const executed = await executeAgentTool(toolName, toolArgs);
            const durationMs = Date.now() - t0;
            if (executed.stale) anyStale = true;

            writeSse(res, 'tool_call', {
              tool: toolName,
              args: toolArgs,
              stale: executed.stale,
              duration_ms: durationMs,
              locality: executed.locality,
              chart_points: executed.chartPoints,
            });
            responseParts.push({
              functionResponse: {
                name: toolName,
                response: executed.result,
              },
            });
          }
          contents.push({role: 'user', parts: responseParts});
        }

        if (anyStale) {
          writeSse(res, 'warning', {
            message: 'Latest station reading is older than 3 hours; treat current figures as slightly delayed.',
          });
        }

        const chunks = finalReply.match(/.{1,64}(\s|$)/g) ?? [finalReply];
        for (const chunk of chunks) {
          writeSse(res, 'token', {text: chunk});
        }

        const updatedHistory = [
          ...history,
          {role: 'user' as const, text: message},
          {role: 'model' as const, text: finalReply},
        ].slice(-20);
        SESSION_MEMORY.set(sessionId, updatedHistory);
        writeSse(res, 'done', {reply: finalReply, stale: anyStale});
        res.end();
        return;
      }

      // Deterministic tool-grounded fallback when GEMINI_API_KEY is not configured
      const loc = inferLocalityFromMessage(message);
      const act = inferActivityFromMessage(message);
      const prof = inferProfileFromMessage(message);

      const t0 = Date.now();
      const aqiExec = await executeAgentTool('get_aqi', {location: loc});
      writeSse(res, 'tool_call', {
        tool: 'get_aqi',
        args: {location: loc},
        stale: aqiExec.stale,
        duration_ms: Date.now() - t0,
        locality: aqiExec.locality,
      });

      const t1 = Date.now();
      const fcExec = await executeAgentTool('get_forecast', {location: loc, hours: 48});
      writeSse(res, 'tool_call', {
        tool: 'get_forecast',
        args: {location: loc, hours: 48},
        stale: fcExec.stale,
        duration_ms: Date.now() - t1,
        locality: fcExec.locality,
        chart_points: fcExec.chartPoints,
      });

      const t2 = Date.now();
      const bestExec = await executeAgentTool('best_time_window', {
        location: loc,
        activity: act,
        daylight_only: true,
      });
      writeSse(res, 'tool_call', {
        tool: 'best_time_window',
        args: {location: loc, activity: act, daylight_only: true},
        stale: bestExec.stale,
        duration_ms: Date.now() - t2,
        locality: bestExec.locality,
      });

      const currentAqi = Number((aqiExec.result as {aqi?: number}).aqi ?? 80);
      const currentPm25 = Number((aqiExec.result as {pm25?: number}).pm25 ?? 0);
      const currentCat = String((aqiExec.result as {category?: string}).category ?? 'Moderate');
      const t3 = Date.now();
      const adviceExec = await executeAgentTool('get_health_advice', {profile: prof, aqi: currentAqi});
      writeSse(res, 'tool_call', {
        tool: 'get_health_advice',
        args: {profile: prof, aqi: currentAqi},
        stale: false,
        duration_ms: Date.now() - t3,
      });

      anyStale = aqiExec.stale || fcExec.stale;
      if (anyStale) {
        writeSse(res, 'warning', {
          message: 'Latest station reading is older than 3 hours; treat current figures as slightly delayed.',
        });
      }

      const windows = ((bestExec.result as {windows?: Array<{start_ist: string; end_ist: string; mean_aqi: number; category: string}>}).windows ?? []);
      const topWindow = windows[0];
      const adviceVerdict = String((adviceExec.result as {verdict?: string}).verdict ?? '');
      const adviceActions = ((adviceExec.result as {actions?: string[]}).actions ?? []).slice(0, 2);

      const lines = [
        `**${aqiExec.locality ?? loc} — Current Air Quality**: CPCB AQI **${currentAqi}** (${currentCat}), PM2.5 **${currentPm25} µg/m³**.`,
        topWindow
          ? `**Cleanest upcoming window (${act})**: ${topWindow.start_ist} – ${topWindow.end_ist} IST (projected mean AQI **${topWindow.mean_aqi}**, ${topWindow.category}).`
          : `**48h Outlook**: Forecast ranges between AQI **${(fcExec.result as {min_aqi?: number}).min_aqi ?? currentAqi}** and **${(fcExec.result as {max_aqi?: number}).max_aqi ?? currentAqi}**.`,
        `**Guidance (${prof})**: ${adviceVerdict}. ${adviceActions.join(' ')}`,
      ];
      const reply = lines.join('\n\n');
      writeSse(res, 'token', {text: reply});
      writeSse(res, 'done', {reply, stale: anyStale});
      res.end();
    } catch (err) {
      writeSse(res, 'error', {
        message: err instanceof Error ? err.message : 'Unable to complete tool-grounded query.',
      });
      res.end();
    }
  });

  return router;
}
