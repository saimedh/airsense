import type {ForecastPoint} from '../api/client';
import {formatIstHour, pm25ToCpcbAqi} from './aqi';
import type {CpcbCategory} from '../styles/tokens';

export type EpisodePresetId =
  | 'winter_inversion'
  | 'diwali_fireworks'
  | 'construction_dust'
  | 'custom';

export interface EpisodePresetMeta {
  id: EpisodePresetId;
  label: string;
  shortLabel: string;
  description: string;
  defaultEmissionMultiplier: number;
  defaultWindKmh: number;
  mixingHeightM: number;
}

export const EPISODE_PRESETS: ReadonlyArray<EpisodePresetMeta> = [
  {
    id: 'winter_inversion',
    label: 'Winter Thermal Inversion',
    shortLabel: 'Winter Inversion',
    description:
      'Shallow nocturnal boundary layer (180–260m) with calm drainage winds traps evening commuter and biomass PM2.5 close to ground until mid-morning solar breakup.',
    defaultEmissionMultiplier: 1.75,
    defaultWindKmh: 4.5,
    mixingHeightM: 210,
  },
  {
    id: 'diwali_fireworks',
    label: 'Diwali / Festival Fireworks',
    shortLabel: 'Festival Spike',
    description:
      'Acute pyrotechnic burst between 19:00–02:00 IST combined with stagnant night air drives rapid multi-tier CPCB category jumps with residual morning haze.',
    defaultEmissionMultiplier: 2.9,
    defaultWindKmh: 5.0,
    mixingHeightM: 240,
  },
  {
    id: 'construction_dust',
    label: 'Arterial Construction Dust Peak',
    shortLabel: 'Construction Dust',
    description:
      'Dry daytime excavation and heavy truck resuspension (09:00–18:00 IST) along ORR, HITEC City, and metro corridors lifts particulate loading across residential buffers.',
    defaultEmissionMultiplier: 1.65,
    defaultWindKmh: 11.0,
    mixingHeightM: 680,
  },
  {
    id: 'custom',
    label: 'Custom Stress Test',
    shortLabel: 'Custom',
    description:
      'Dial emission intensity and wind dispersion directly to test how current baseline forecasts respond to stagnation or rapid ventilation.',
    defaultEmissionMultiplier: 2.0,
    defaultWindKmh: 7.0,
    mixingHeightM: 400,
  },
];

export interface SimulatedForecastPoint {
  ts: string;
  label: string;
  istHour: number;
  baselinePm25: number;
  simulatedPm25: number;
  baselineAqi: number;
  simulatedAqi: number;
  baselineCategory: CpcbCategory;
  simulatedCategory: CpcbCategory;
  simulatedColor: string;
}

export interface CategoryTransitionEvent {
  ts: string;
  label: string;
  fromCategory: CpcbCategory;
  toCategory: CpcbCategory;
  simulatedAqi: number;
  direction: 'worsening' | 'improving';
}

export interface EpisodeSimulationResult {
  points: SimulatedForecastPoint[];
  transitions: CategoryTransitionEvent[];
  baselinePeakAqi: number;
  simulatedPeakAqi: number;
  peakDeltaAqi: number;
  peakLabel: string;
  poorPlusHoursBaseline: number;
  poorPlusHoursSimulated: number;
  recoveryLabel: string | null;
}

const CATEGORY_RANK: Record<CpcbCategory, number> = {
  Good: 0,
  Satisfactory: 1,
  Moderate: 2,
  Poor: 3,
  'Very Poor': 4,
  Severe: 5,
};

function getIstHour(iso: string): number {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return 12;
  const ist = new Date(dt.getTime() + 5.5 * 3600 * 1000);
  return ist.getUTCHours();
}

function diurnalEpisodeShape(preset: EpisodePresetId, istHour: number, index: number): number {
  if (preset === 'winter_inversion') {
    // Strongest trapping between 19:00 and 09:00 IST
    if (istHour >= 20 || istHour <= 7) return 1.24;
    if (istHour === 8 || istHour === 19) return 1.1;
    return 0.78;
  }
  if (preset === 'diwali_fireworks') {
    // Acute night burst on first evening/night, tapering by next afternoon
    const isDayOneBurst = index < 30;
    const burstScale = isDayOneBurst ? 1.0 : 0.62;
    if (istHour >= 20 || istHour <= 2) return 1.38 * burstScale;
    if (istHour >= 3 && istHour <= 9) return 1.08 * burstScale;
    return 0.68 * burstScale;
  }
  if (preset === 'construction_dust') {
    if (istHour >= 9 && istHour <= 18) return 1.25;
    if (istHour >= 19 && istHour <= 21) return 0.95;
    return 0.72;
  }
  return 1.0;
}

export function simulateAirQualityEpisode(
  baselinePoints: ForecastPoint[],
  preset: EpisodePresetId,
  emissionMultiplier: number,
  windSpeedOverrideKmh: number,
): EpisodeSimulationResult {
  const safeWind = Math.max(2, Math.min(30, windSpeedOverrideKmh));
  const safeEmission = Math.max(0.5, Math.min(4.0, emissionMultiplier));

  const points: SimulatedForecastPoint[] = [];
  const transitions: CategoryTransitionEvent[] = [];

  let baselinePeakAqi = 0;
  let simulatedPeakAqi = 0;
  let peakLabel = '—';
  let poorPlusHoursBaseline = 0;
  let poorPlusHoursSimulated = 0;
  let peakIndex = -1;

  for (let i = 0; i < baselinePoints.length; i += 1) {
    const pt = baselinePoints[i];
    const istHour = getIstHour(pt.target_ts);
    const baseWind = Math.max(3, pt.wind_speed_kmh ?? 10);
    // Ventilation scaling: calmer wind concentrates emissions near ground
    const ventilationFactor = Math.max(0.62, Math.min(1.65, Math.pow(baseWind / safeWind, 0.42)));
    const shape = diurnalEpisodeShape(preset, istHour, i);

    // Blend baseline background with amplified local anthropogenic increment
    const effectiveMultiplier = 1 + (safeEmission * shape - 1) * ventilationFactor;
    const simulatedPm25 = Math.round(Math.max(4, Math.min(480, pt.pm25_pred * Math.max(0.45, effectiveMultiplier))) * 10) / 10;

    const baseMeta = pm25ToCpcbAqi(pt.pm25_pred);
    const simMeta = pm25ToCpcbAqi(simulatedPm25);
    const label = formatIstHour(pt.target_ts);

    const row: SimulatedForecastPoint = {
      ts: pt.target_ts,
      label,
      istHour,
      baselinePm25: pt.pm25_pred,
      simulatedPm25,
      baselineAqi: pt.aqi,
      simulatedAqi: simMeta.aqi,
      baselineCategory: baseMeta.category,
      simulatedCategory: simMeta.category,
      simulatedColor: simMeta.color,
    };

    if (pt.aqi > baselinePeakAqi) baselinePeakAqi = pt.aqi;
    if (simMeta.aqi > simulatedPeakAqi) {
      simulatedPeakAqi = simMeta.aqi;
      peakLabel = label;
      peakIndex = i;
    }
    if (pt.aqi > 200) poorPlusHoursBaseline += 1;
    if (simMeta.aqi > 200) poorPlusHoursSimulated += 1;

    if (i > 0) {
      const prev = points[i - 1];
      if (prev.simulatedCategory !== simMeta.category) {
        transitions.push({
          ts: pt.target_ts,
          label,
          fromCategory: prev.simulatedCategory,
          toCategory: simMeta.category,
          simulatedAqi: simMeta.aqi,
          direction:
            CATEGORY_RANK[simMeta.category] > CATEGORY_RANK[prev.simulatedCategory]
              ? 'worsening'
              : 'improving',
        });
      }
    }

    points.push(row);
  }

  let recoveryLabel: string | null = null;
  if (peakIndex >= 0 && simulatedPeakAqi > 100) {
    for (let j = peakIndex + 1; j < points.length; j += 1) {
      if (points[j].simulatedAqi <= 100) {
        recoveryLabel = points[j].label;
        break;
      }
    }
  }

  return {
    points,
    transitions: transitions.slice(0, 8),
    baselinePeakAqi,
    simulatedPeakAqi,
    peakDeltaAqi: simulatedPeakAqi - baselinePeakAqi,
    peakLabel,
    poorPlusHoursBaseline,
    poorPlusHoursSimulated,
    recoveryLabel,
  };
}
