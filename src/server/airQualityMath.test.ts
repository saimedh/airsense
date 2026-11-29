import {describe, expect, it} from 'vitest';
import {
  cleanDisplayLocation,
  cpcbMetaFromAqi,
  formatIstDateKey,
  formatIstHourLabel,
  haversineKm,
  isIstWeekend,
  parseCoordinateQuery,
  pm25ToCpcbAqi,
} from './airQualityMath';
import {resolveLocality} from './stationCatalog';

describe('airQualityMath & stationCatalog', () => {
  it('computes CPCB AQI and clamps out-of-range PM2.5 values', () => {
    expect(pm25ToCpcbAqi(-5)).toMatchObject({aqi: 0, category: 'Good'});
    expect(pm25ToCpcbAqi(30)).toMatchObject({aqi: 50, category: 'Good'});
    expect(pm25ToCpcbAqi(60)).toMatchObject({aqi: 100, category: 'Satisfactory'});
    expect(pm25ToCpcbAqi(90)).toMatchObject({aqi: 200, category: 'Moderate'});
    expect(pm25ToCpcbAqi(650)).toMatchObject({aqi: 500, category: 'Severe'});
  });

  it('maps AQI scores to CPCB metadata bands', () => {
    expect(cpcbMetaFromAqi(35).category).toBe('Good');
    expect(cpcbMetaFromAqi(88).category).toBe('Satisfactory');
    expect(cpcbMetaFromAqi(155).category).toBe('Moderate');
    expect(cpcbMetaFromAqi(255).category).toBe('Poor');
    expect(cpcbMetaFromAqi(355).category).toBe('Very Poor');
    expect(cpcbMetaFromAqi(455).category).toBe('Severe');
  });

  it('parses GPS coordinate tokens and rejects out-of-bounds coordinates', () => {
    expect(parseCoordinateQuery('gps:17.4401,78.3489|Gachibowli')).toEqual({
      lat: 17.4401,
      lon: 78.3489,
      label: 'Gachibowli',
    });
    expect(parseCoordinateQuery('51.5072, -0.1276')).toEqual({
      lat: 51.5072,
      lon: -0.1276,
      label: undefined,
    });
    expect(parseCoordinateQuery('95.0, 200.0')).toBeNull();
    expect(parseCoordinateQuery('Gachibowli')).toBeNull();
  });

  it('cleans GPS display labels cleanly', () => {
    expect(cleanDisplayLocation('gps:17.44,78.35|Financial District, Hyderabad')).toBe(
      'Financial District, Hyderabad',
    );
    expect(cleanDisplayLocation('')).toBe('Gachibowli, Hyderabad');
  });

  it('computes accurate Haversine distance between Hyderabad stations', () => {
    const km = haversineKm(17.4401, 78.3489, 17.3616, 78.4747);
    expect(km).toBeGreaterThan(14);
    expect(km).toBeLessThan(18);
  });

  it('formats IST date keys, hour labels, and weekend detection accurately', () => {
    // 2026-11-28T18:30:00Z is 2026-11-29 00:00 IST (Sunday)
    const sundayMidnightIst = '2026-11-28T18:30:00.000Z';
    expect(formatIstDateKey(sundayMidnightIst)).toBe('2026-11-29');
    expect(formatIstHourLabel(sundayMidnightIst)).toBe('00:00');
    expect(isIstWeekend(sundayMidnightIst)).toBe(true);
  });

  it('resolves exact, alias, fuzzy, and unknown Hyderabad localities', () => {
    expect(resolveLocality('Gachibowli').matched?.slug).toBe('gachibowli');
    expect(resolveLocality('madhapur').matched?.slug).toBe('hitec_city');
    expect(resolveLocality('gachibwli').matched?.slug).toBe('gachibowli');
    const unknown = resolveLocality('zzzzunknownplace');
    expect(unknown.matched).toBeNull();
    expect(unknown.suggestions.length).toBeGreaterThan(0);
  });
});
