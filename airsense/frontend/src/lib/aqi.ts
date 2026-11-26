import {CPCB_COLORS, CPCB_TEXT_ON_BG, type CpcbCategory} from '../styles/tokens';

export interface CpcbBand {
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
  category: CpcbCategory;
}

export const CPCB_PM25_BREAKPOINTS: ReadonlyArray<CpcbBand> = [
  {cLow: 0, cHigh: 30, iLow: 0, iHigh: 50, category: 'Good'},
  {cLow: 31, cHigh: 60, iLow: 51, iHigh: 100, category: 'Satisfactory'},
  {cLow: 61, cHigh: 90, iLow: 101, iHigh: 200, category: 'Moderate'},
  {cLow: 91, cHigh: 120, iLow: 201, iHigh: 300, category: 'Poor'},
  {cLow: 121, cHigh: 250, iLow: 301, iHigh: 400, category: 'Very Poor'},
  {cLow: 251, cHigh: 500, iLow: 401, iHigh: 500, category: 'Severe'},
];

export function pm25ToCpcbAqi(pm25: number): {
  aqi: number;
  category: CpcbCategory;
  color: string;
  textColor: string;
} {
  const safe = Number.isFinite(pm25) ? Math.max(0, pm25) : 0;
  for (let i = 0; i < CPCB_PM25_BREAKPOINTS.length; i += 1) {
    const band = CPCB_PM25_BREAKPOINTS[i];
    const next = CPCB_PM25_BREAKPOINTS[i + 1];
    if (safe <= band.cHigh) {
      const aqi = Math.round(
        ((band.iHigh - band.iLow) / (band.cHigh - band.cLow)) * (safe - band.cLow) + band.iLow,
      );
      return {
        aqi,
        category: band.category,
        color: CPCB_COLORS[band.category],
        textColor: CPCB_TEXT_ON_BG[band.category],
      };
    }
    if (next && safe < next.cLow) {
      const aqi = Math.round(
        ((next.iLow - band.iHigh) / (next.cLow - band.cHigh)) * (safe - band.cHigh) + band.iHigh,
      );
      const category = aqi <= band.iHigh ? band.category : next.category;
      return {
        aqi,
        category,
        color: CPCB_COLORS[category],
        textColor: CPCB_TEXT_ON_BG[category],
      };
    }
  }
  return {
    aqi: 500,
    category: 'Severe',
    color: CPCB_COLORS.Severe,
    textColor: CPCB_TEXT_ON_BG.Severe,
  };
}

export function aqiToCpcbMeta(aqi: number): {
  category: CpcbCategory;
  color: string;
  textColor: string;
} {
  if (aqi <= 50) return {category: 'Good', color: CPCB_COLORS.Good, textColor: CPCB_TEXT_ON_BG.Good};
  if (aqi <= 100)
    return {
      category: 'Satisfactory',
      color: CPCB_COLORS.Satisfactory,
      textColor: CPCB_TEXT_ON_BG.Satisfactory,
    };
  if (aqi <= 200)
    return {category: 'Moderate', color: CPCB_COLORS.Moderate, textColor: CPCB_TEXT_ON_BG.Moderate};
  if (aqi <= 300) return {category: 'Poor', color: CPCB_COLORS.Poor, textColor: CPCB_TEXT_ON_BG.Poor};
  if (aqi <= 400)
    return {
      category: 'Very Poor',
      color: CPCB_COLORS['Very Poor'],
      textColor: CPCB_TEXT_ON_BG['Very Poor'],
    };
  return {category: 'Severe', color: CPCB_COLORS.Severe, textColor: CPCB_TEXT_ON_BG.Severe};
}

export function formatIstDateTime(isoString: string): string {
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return isoString;
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(dt) + ' IST'
    );
  } catch {
    return isoString;
  }
}

export function formatIstHour(isoString: string): string {
  try {
    const dt = new Date(isoString);
    if (Number.isNaN(dt.getTime())) return isoString;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(dt);
  } catch {
    return isoString;
  }
}

export function parseGpsLocalityToken(
  raw: string,
): {lat: number; lon: number; label: string} | null {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith('gps:')) return null;
  const body = trimmed.slice(4);
  const [coordPart, labelPart] = body.split('|');
  const [latStr, lonStr] = (coordPart ?? '').split(',');
  const lat = Number(latStr);
  const lon = Number(lonStr);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const label = labelPart?.trim() || `${lat.toFixed(4)}°, ${lon.toFixed(4)}°`;
  return {lat, lon, label};
}

export function displayLocalityName(raw: string): string {
  if (!raw) return 'Gachibowli';
  const parsed = parseGpsLocalityToken(raw);
  if (parsed) return parsed.label;
  return raw.replace(/\s*\(Open-Meteo Proxy\)\s*/i, '').trim();
}

