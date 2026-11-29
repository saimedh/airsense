import {describe, expect, it} from 'vitest';
import type {ForecastPoint} from '../api/client';
import {simulateAirQualityEpisode} from './episodeSimulator';

function buildBaselinePoints(hours = 24, pm25 = 42, windKmh = 10): ForecastPoint[] {
  const start = Date.parse('2026-11-28T12:00:00.000Z');
  return Array.from({length: hours}, (_, idx) => ({
    target_ts: new Date(start + idx * 3600 * 1000).toISOString(),
    horizon_h: idx + 1,
    pm25_pred: pm25,
    pm25_lower: pm25 - 5,
    pm25_upper: pm25 + 6,
    aqi: 70,
    category: 'Satisfactory',
    color: '#98CB4F',
    wind_speed_kmh: windKmh,
    wind_direction_deg: 110,
    boundary_layer_height_m: 450,
    inversion_risk: 'Moderate',
  }));
}

describe('simulateAirQualityEpisode', () => {
  it('amplifies PM2.5 and AQI peaks under high-emission stagnant inversion conditions', () => {
    const baseline = buildBaselinePoints(24, 48, 12);
    const result = simulateAirQualityEpisode(baseline, 'winter_inversion', 2.2, 4.0);

    expect(result.points).toHaveLength(24);
    expect(result.simulatedPeakAqi).toBeGreaterThan(result.baselinePeakAqi);
    expect(result.peakDeltaAqi).toBe(result.simulatedPeakAqi - result.baselinePeakAqi);
  });

  it('reduces peak accumulation when wind ventilation is strong', () => {
    const baseline = buildBaselinePoints(24, 55, 10);
    const stagnant = simulateAirQualityEpisode(baseline, 'diwali_fireworks', 2.6, 3.5);
    const breezy = simulateAirQualityEpisode(baseline, 'diwali_fireworks', 2.6, 22.0);

    expect(stagnant.simulatedPeakAqi).toBeGreaterThan(breezy.simulatedPeakAqi);
  });

  it('clamps extreme out-of-range inputs safely without producing NaN', () => {
    const baseline = buildBaselinePoints(12, 80, 10);
    const result = simulateAirQualityEpisode(baseline, 'custom', 99, 0);

    for (const pt of result.points) {
      expect(Number.isFinite(pt.simulatedPm25)).toBe(true);
      expect(pt.simulatedPm25).toBeLessThanOrEqual(480);
      expect(pt.simulatedAqi).toBeLessThanOrEqual(500);
    }
  });
});
