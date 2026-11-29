export type CpcbCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe';

export const CPCB_BREAKPOINTS: ReadonlyArray<
  [number, number, number, number, CpcbCategory, string]
> = [
  [0, 30, 0, 50, 'Good', '#009865'],
  [30, 60, 51, 100, 'Satisfactory', '#98CB4F'],
  [60, 90, 101, 200, 'Moderate', '#FFDE33'],
  [90, 120, 201, 300, 'Poor', '#FF9933'],
  [120, 250, 301, 400, 'Very Poor', '#CC0033'],
  [250, 500, 401, 500, 'Severe', '#7E0023'],
];

export function pm25ToCpcbAqi(pm25Raw: number): {
  aqi: number;
  category: CpcbCategory;
  color: string;
} {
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

export function cpcbMetaFromAqi(aqi: number): {category: CpcbCategory; color: string} {
  if (aqi <= 50) return {category: 'Good', color: '#15803D'};
  if (aqi <= 100) return {category: 'Satisfactory', color: '#65A30D'};
  if (aqi <= 200) return {category: 'Moderate', color: '#CA8A04'};
  if (aqi <= 300) return {category: 'Poor', color: '#EA580C'};
  if (aqi <= 400) return {category: 'Very Poor', color: '#DC2626'};
  return {category: 'Severe', color: '#7F1D1D'};
}

export function levenshtein(a: string, b: string): number {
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

export function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length, 1);
  return 1 - levenshtein(a, b) / maxLen;
}

export function parseCoordinateQuery(
  query: string,
): {lat: number; lon: number; label?: string} | null {
  const trimmed = query.trim();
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

export function cleanDisplayLocation(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.toLowerCase().startsWith('gps:')) {
    const pipeIdx = trimmed.indexOf('|');
    if (pipeIdx !== -1 && pipeIdx < trimmed.length - 1) {
      return trimmed.slice(pipeIdx + 1).trim();
    }
  }
  return trimmed || 'Gachibowli, Hyderabad';
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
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

export function formatIstShort(iso: string): string {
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

export function formatIstHourLabel(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '--:00';
  const ist = new Date(ms + 5.5 * 3600 * 1000);
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  return `${hh}:00`;
}

export function istHourOf(iso: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date(iso));
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  return Number.isFinite(h) ? h % 24 : 12;
}

export function formatIstDateKey(iso: string): string {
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

export function formatIstDayLabel(iso: string): string {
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

export function isIstWeekend(iso: string): boolean {
  const wd = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
  }).format(new Date(iso));
  return wd === 'Sat' || wd === 'Sun';
}
