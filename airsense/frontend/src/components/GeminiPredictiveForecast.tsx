import {useQuery} from '@tanstack/react-query';
import {AlertCircle, RefreshCw, Sparkles, TrendingDown, TrendingUp, Activity} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {apiClient, type AiPredictiveForecastResponse} from '../api/client';
import {displayLocalityName, formatIstDateTime} from '../lib/aqi';

interface GeminiPredictiveForecastProps {
  locality: string;
}

type HistoryWindowDays = 3 | 7 | 14;
type MetricMode = 'aqi' | 'pm25';

interface ChartDatum {
  key: string;
  label: string;
  phase: 'Observed' | 'Forecast';
  observedVal: number | null;
  forecastVal: number | null;
  bandRange: [number, number] | null;
  diurnalVal: number | null;
  aqi: number;
  pm25: number;
  lowerAqi: number | null;
  upperAqi: number | null;
  lowerPm25: number | null;
  upperPm25: number | null;
  category: string;
  regime: string | null;
  windKmh: number | null;
  inversionRisk: string | null;
  hourOffset: number | null;
}

const LOOKBACK_OPTIONS: ReadonlyArray<{days: HistoryWindowDays; label: string}> = [
  {days: 3, label: '3d'},
  {days: 7, label: '7d'},
  {days: 14, label: '14d'},
];

function cpcbLabelFromAqi(aqi: number): string {
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Satisfactory';
  if (aqi <= 200) return 'Moderate';
  if (aqi <= 300) return 'Poor';
  if (aqi <= 400) return 'Very Poor';
  return 'Severe';
}

function trendTone(trend: string): {
  textClass: string;
  glyph: 'down' | 'up' | 'flat';
} {
  const lower = trend.toLowerCase();
  if (lower.includes('improv')) {
    return {textClass: 'text-emerald-700 dark:text-emerald-400', glyph: 'down'};
  }
  if (lower.includes('worsen') || lower.includes('rising') || lower.includes('deterior')) {
    return {textClass: 'text-rose-700 dark:text-rose-400', glyph: 'up'};
  }
  if (lower.includes('volat')) {
    return {textClass: 'text-amber-700 dark:text-amber-400', glyph: 'flat'};
  }
  return {textClass: 'text-stone-800 dark:text-stone-200', glyph: 'flat'};
}

function impactTone(impact: string): string {
  const lower = impact.toLowerCase();
  if (lower === 'high') return 'text-rose-700 dark:text-rose-400';
  if (lower === 'medium') return 'text-amber-700 dark:text-amber-400';
  return 'text-stone-600 dark:text-stone-400';
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{payload?: ChartDatum}>;
  metric: MetricMode;
}

function PredictiveTooltip({active, payload, metric}: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0]?.payload;
  if (!pt) return null;

  const isForecast = pt.phase === 'Forecast';

  return (
    <div className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2.5 text-xs shadow-sm min-w-[210px]">
      <div className="flex items-center justify-between gap-4 border-b border-stone-200 dark:border-neutral-800 pb-1.5 mb-1.5">
        <span className="font-mono font-semibold text-stone-950 dark:text-stone-100 tabular-nums">
          {pt.label} IST{pt.hourOffset ? ` (+${pt.hourOffset}h)` : ''}
        </span>
        <span
          className={`font-medium ${
            isForecast
              ? 'text-[#1E3A8A] dark:text-blue-400'
              : 'text-stone-500 dark:text-stone-400'
          }`}
        >
          {isForecast ? 'Gemini Forecast' : 'Observed'}
        </span>
      </div>

      <div className="space-y-1 font-mono tabular-nums text-stone-700 dark:text-stone-300">
        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-stone-400">
            {metric === 'aqi' ? 'CPCB AQI' : 'PM2.5'}
          </span>
          <span className="font-semibold text-stone-950 dark:text-stone-100">
            {metric === 'aqi' ? `${pt.aqi} (${pt.category})` : `${pt.pm25.toFixed(1)} µg/m³`}
          </span>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-stone-500 dark:text-stone-400">
            {metric === 'aqi' ? 'PM2.5' : 'CPCB AQI'}
          </span>
          <span>
            {metric === 'aqi' ? `${pt.pm25.toFixed(1)} µg/m³` : `${pt.aqi} (${pt.category})`}
          </span>
        </div>

        {isForecast && pt.lowerAqi !== null && pt.upperAqi !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-stone-500 dark:text-stone-400">90% Band</span>
            <span>
              {metric === 'aqi'
                ? `${pt.lowerAqi}–${pt.upperAqi}`
                : `${pt.lowerPm25?.toFixed(1)}–${pt.upperPm25?.toFixed(1)} µg/m³`}
            </span>
          </div>
        )}

        {pt.diurnalVal !== null && metric === 'aqi' && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-stone-500 dark:text-stone-400">Diurnal Norm</span>
            <span className="text-amber-700 dark:text-amber-400">{pt.diurnalVal}</span>
          </div>
        )}

        {pt.windKmh !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="text-stone-500 dark:text-stone-400">Wind / Inv.</span>
            <span>
              {pt.windKmh.toFixed(1)} km/h · {pt.inversionRisk ?? 'low'}
            </span>
          </div>
        )}
      </div>

      {pt.regime && (
        <div className="mt-1.5 pt-1.5 border-t border-stone-200 dark:border-neutral-800 text-[11px] text-stone-600 dark:text-stone-400">
          Regime: <span className="text-stone-900 dark:text-stone-200 font-medium">{pt.regime}</span>
        </div>
      )}
    </div>
  );
}

export function GeminiPredictiveForecast({locality}: GeminiPredictiveForecastProps) {
  const [historyDays, setHistoryDays] = useState<HistoryWindowDays>(7);
  const [metric, setMetric] = useState<MetricMode>('aqi');
  const [showDiurnal, setShowDiurnal] = useState<boolean>(true);

  const cleanLocality = displayLocalityName(locality);

  const forecastQuery = useQuery<AiPredictiveForecastResponse, Error>({
    queryKey: ['ai-predictive-forecast', locality, historyDays],
    queryFn: () => apiClient.getPredictiveForecast({location: locality, historyDays}),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const data = forecastQuery.data;

  const {chartData, nowKey, keyLabelMap} = useMemo(() => {
    if (!data) {
      return {
        chartData: [] as ChartDatum[],
        nowKey: null as string | null,
        keyLabelMap: new Map<string, string>(),
      };
    }

    const rows: ChartDatum[] = [];
    const labels = new Map<string, string>();

    data.observed_24h.forEach((pt, idx) => {
      const val = metric === 'aqi' ? pt.aqi : pt.pm25;
      const key = `obs-${idx}-${pt.ts_utc}`;
      labels.set(key, pt.label_ist);
      rows.push({
        key,
        label: pt.label_ist,
        phase: 'Observed',
        observedVal: val,
        forecastVal: null,
        bandRange: null,
        diurnalVal: metric === 'aqi' ? pt.diurnal_baseline_aqi : null,
        aqi: pt.aqi,
        pm25: pt.pm25,
        lowerAqi: null,
        upperAqi: null,
        lowerPm25: null,
        upperPm25: null,
        category: pt.category,
        regime: null,
        windKmh: null,
        inversionRisk: null,
        hourOffset: null,
      });
    });

    const bridgeIndex = rows.length - 1;
    let pivotKey: string | null = null;

    if (bridgeIndex >= 0) {
      pivotKey = rows[bridgeIndex].key;
      const bridgeVal = rows[bridgeIndex].observedVal;
      if (bridgeVal !== null) {
        rows[bridgeIndex] = {
          ...rows[bridgeIndex],
          forecastVal: bridgeVal,
          bandRange: [bridgeVal, bridgeVal],
        };
      }
    }

    data.forecast_24h.forEach((pt) => {
      const val = metric === 'aqi' ? pt.predicted_aqi : pt.predicted_pm25;
      const low = metric === 'aqi' ? pt.lower_aqi : pt.lower_pm25;
      const high = metric === 'aqi' ? pt.upper_aqi : pt.upper_pm25;
      const key = `fc-${pt.hour_offset}-${pt.target_ts}`;
      labels.set(key, pt.label_ist);
      rows.push({
        key,
        label: pt.label_ist,
        phase: 'Forecast',
        observedVal: null,
        forecastVal: val,
        bandRange: [low, high],
        diurnalVal: metric === 'aqi' ? pt.diurnal_baseline_aqi : null,
        aqi: pt.predicted_aqi,
        pm25: pt.predicted_pm25,
        lowerAqi: pt.lower_aqi,
        upperAqi: pt.upper_aqi,
        lowerPm25: pt.lower_pm25,
        upperPm25: pt.upper_pm25,
        category: pt.category,
        regime: pt.regime,
        windKmh: pt.wind_speed_kmh,
        inversionRisk: pt.inversion_risk,
        hourOffset: pt.hour_offset,
      });
    });

    return {chartData: rows, nowKey: pivotKey, keyLabelMap: labels};
  }, [data, metric]);

  const yDomainMax = useMemo(() => {
    if (chartData.length === 0) return metric === 'aqi' ? 200 : 100;
    let maxVal = 0;
    for (const row of chartData) {
      if (row.observedVal !== null && row.observedVal > maxVal) maxVal = row.observedVal;
      if (row.forecastVal !== null && row.forecastVal > maxVal) maxVal = row.forecastVal;
      if (row.bandRange && row.bandRange[1] > maxVal) maxVal = row.bandRange[1];
      if (showDiurnal && row.diurnalVal !== null && row.diurnalVal > maxVal) {
        maxVal = row.diurnalVal;
      }
    }
    const step = metric === 'aqi' ? 50 : 25;
    return Math.max(metric === 'aqi' ? 120 : 60, Math.ceil((maxVal + 15) / step) * step);
  }, [chartData, metric, showDiurnal]);

  const trend = trendTone(data?.analysis.trend_direction ?? 'Stable');

  return (
    <section
      aria-labelledby="gemini-predictive-heading"
      className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
            <Sparkles className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>Predictive Pattern Analysis</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{data?.location ?? cleanLocality}</span>
            {data && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums whitespace-nowrap">
                  {data.history_summary.sample_count}h analyzed
                </span>
              </>
            )}
          </div>
          <h2
            id="gemini-predictive-heading"
            className="font-display text-xl font-medium tracking-tight text-stone-950 dark:text-stone-100"
          >
            Gemini 24-Hour Predictive Trajectory
          </h2>
          <p className="text-xs text-stone-600 dark:text-stone-400">
            Synthesizes {historyDays}-day historic hourly telemetry, weekday/weekend diurnal cycles,
            and upcoming boundary-layer dispersion into a 24-hour forecast with 90% uncertainty bounds.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center gap-0.5 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]"
            role="group"
            aria-label="Historic analysis lookback window"
          >
            {LOOKBACK_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                aria-pressed={historyDays === opt.days}
                onClick={() => setHistoryDays(opt.days)}
                className={`px-2.5 py-1.5 rounded-sm text-xs font-mono font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-400 ${
                  historyDays === opt.days
                    ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div
            className="inline-flex items-center gap-0.5 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]"
            role="group"
            aria-label="Chart metric"
          >
            <button
              type="button"
              aria-pressed={metric === 'aqi'}
              onClick={() => setMetric('aqi')}
              className={`px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-400 ${
                metric === 'aqi'
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              CPCB AQI
            </button>
            <button
              type="button"
              aria-pressed={metric === 'pm25'}
              onClick={() => setMetric('pm25')}
              className={`px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-400 ${
                metric === 'pm25'
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              PM2.5
            </button>
          </div>

          {metric === 'aqi' && (
            <button
              type="button"
              onClick={() => setShowDiurnal((v) => !v)}
              aria-pressed={showDiurnal}
              className={`px-3 py-2 rounded-sm border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                showDiurnal
                  ? 'border-amber-500/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-300'
                  : 'border-stone-200 dark:border-neutral-800 text-stone-600 dark:text-stone-400 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              Diurnal Norm
            </button>
          )}

          <button
            type="button"
            onClick={() => void forecastQuery.refetch()}
            disabled={forecastQuery.isFetching}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${forecastQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{forecastQuery.isFetching ? 'Analyzing…' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {forecastQuery.isLoading && (
        <div className="space-y-4 animate-pulse" aria-busy="true">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="h-20 rounded-sm bg-stone-100 dark:bg-neutral-800/80" />
            <div className="h-20 rounded-sm bg-stone-100 dark:bg-neutral-800/80" />
            <div className="h-20 rounded-sm bg-stone-100 dark:bg-neutral-800/80" />
            <div className="h-20 rounded-sm bg-stone-100 dark:bg-neutral-800/80" />
          </div>
          <div className="h-80 rounded-sm bg-stone-100 dark:bg-neutral-800/80" />
        </div>
      )}

      {forecastQuery.isError && !data && (
        <div
          role="alert"
          className="rounded-sm border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{forecastQuery.error.message || 'Unable to generate Gemini predictive forecast.'}</span>
          </div>
          <button
            type="button"
            onClick={() => void forecastQuery.refetch()}
            className="px-3.5 py-1.5 rounded-sm bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Retry Analysis
          </button>
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-3.5">
              <div className="text-xs text-stone-500 dark:text-stone-400">24h Projected Peak</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-100">
                  {data.analysis.peak_window.expected_aqi}
                </span>
                <span className="text-xs font-mono text-stone-500 dark:text-stone-400">AQI</span>
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400 font-mono tabular-nums">
                {data.analysis.peak_window.hour_label} ·{' '}
                {cpcbLabelFromAqi(data.analysis.peak_window.expected_aqi)}
              </div>
            </div>

            <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-3.5">
              <div className="text-xs text-stone-500 dark:text-stone-400">Cleanest 24h Window</div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-100">
                  {data.analysis.cleanest_window.expected_aqi}
                </span>
                <span className="text-xs font-mono text-stone-500 dark:text-stone-400">AQI</span>
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400 font-mono tabular-nums">
                {data.analysis.cleanest_window.hour_label} ·{' '}
                {cpcbLabelFromAqi(data.analysis.cleanest_window.expected_aqi)}
              </div>
            </div>

            <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-3.5">
              <div className="text-xs text-stone-500 dark:text-stone-400">Trajectory &amp; Confidence</div>
              <div className={`mt-1 flex items-center gap-1.5 text-xl font-semibold ${trend.textClass}`}>
                {trend.glyph === 'down' && <TrendingDown className="h-5 w-5 shrink-0" aria-hidden="true" />}
                {trend.glyph === 'up' && <TrendingUp className="h-5 w-5 shrink-0" aria-hidden="true" />}
                {trend.glyph === 'flat' && <Activity className="h-5 w-5 shrink-0" aria-hidden="true" />}
                <span>{data.analysis.trend_direction}</span>
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                Confidence: <span className="font-medium text-stone-900 dark:text-stone-200">{data.analysis.confidence_level}</span>
              </div>
            </div>

            <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-3.5">
              <div className="text-xs text-stone-500 dark:text-stone-400">
                {data.history_days}d Historic Baseline
              </div>
              <div className="mt-1 flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-semibold tabular-nums text-stone-950 dark:text-stone-100">
                  {data.history_summary.mean_aqi ?? '—'}
                </span>
                <span className="text-xs font-mono text-stone-500 dark:text-stone-400">mean AQI</span>
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400 font-mono tabular-nums">
                Range {data.history_summary.min_aqi ?? '—'}–{data.history_summary.max_aqi ?? '—'}
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 bg-stone-500 dark:bg-stone-400 inline-block" aria-hidden="true" />
                  Past 24h Observed
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-0.5 w-4 bg-[#1E3A8A] dark:bg-blue-400 inline-block" aria-hidden="true" />
                  Next 24h Gemini Forecast
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-4 bg-[#1E3A8A]/20 dark:bg-blue-500/25 border border-[#1E3A8A]/40 inline-block" aria-hidden="true" />
                  90% Uncertainty Band
                </span>
                {metric === 'aqi' && showDiurnal && (
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className="h-0.5 w-4 border-t-2 border-dashed border-amber-600 dark:border-amber-400 inline-block"
                      aria-hidden="true"
                    />
                    {data.history_days}d Diurnal Norm
                  </span>
                )}
              </div>
              <span className="font-mono tabular-nums">
                Updated {formatIstDateTime(data.as_of)}
              </span>
            </div>

            <div
              role="img"
              aria-label={`48-hour observed and Gemini 24-hour predictive ${metric === 'aqi' ? 'CPCB AQI' : 'PM2.5'} chart for ${data.location}. Projected peak ${data.analysis.peak_window.expected_aqi} AQI at ${data.analysis.peak_window.hour_label}; cleanest window ${data.analysis.cleanest_window.expected_aqi} AQI at ${data.analysis.cleanest_window.hour_label}.`}
              className="h-80 w-full cursor-crosshair"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{top: 12, right: 16, left: 0, bottom: 4}}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.35} />
                  <XAxis
                    dataKey="key"
                    tickFormatter={(k: string) => keyLabelMap.get(k) ?? ''}
                    tick={{fontSize: 11, fill: '#78716C'}}
                    minTickGap={26}
                    axisLine={{stroke: '#D6D3D1'}}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, yDomainMax]}
                    tick={{fontSize: 11, fill: '#78716C'}}
                    width={42}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip content={<PredictiveTooltip metric={metric} />} />

                  {metric === 'aqi' && (
                    <>
                      <ReferenceLine
                        y={100}
                        stroke="#CA8A04"
                        strokeDasharray="2 4"
                        strokeOpacity={0.45}
                        label={{
                          value: 'Moderate 100',
                          position: 'insideTopRight',
                          fill: '#A16207',
                          fontSize: 10,
                        }}
                      />
                      {yDomainMax >= 200 && (
                        <ReferenceLine
                          y={200}
                          stroke="#EA580C"
                          strokeDasharray="2 4"
                          strokeOpacity={0.45}
                          label={{
                            value: 'Poor 200',
                            position: 'insideTopRight',
                            fill: '#C2410C',
                            fontSize: 10,
                          }}
                        />
                      )}
                    </>
                  )}

                  {nowKey && (
                    <ReferenceLine
                      x={nowKey}
                      stroke="#1E3A8A"
                      strokeDasharray="4 4"
                      strokeWidth={1.5}
                      label={{
                        value: 'Now',
                        position: 'top',
                        fill: '#1E3A8A',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    />
                  )}

                  <Area
                    type="monotone"
                    dataKey="bandRange"
                    stroke="none"
                    fill="#1E3A8A"
                    fillOpacity={0.14}
                    connectNulls={false}
                    isAnimationActive={false}
                  />

                  {metric === 'aqi' && showDiurnal && (
                    <Line
                      type="monotone"
                      dataKey="diurnalVal"
                      stroke="#D97706"
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                      dot={false}
                      connectNulls
                      isAnimationActive={false}
                    />
                  )}

                  <Line
                    type="monotone"
                    dataKey="observedVal"
                    stroke="#57534E"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{r: 4, fill: '#57534E'}}
                    connectNulls={false}
                    isAnimationActive={false}
                  />

                  <Line
                    type="monotone"
                    dataKey="forecastVal"
                    stroke="#1E3A8A"
                    strokeWidth={2.5}
                    dot={false}
                    activeDot={{r: 4.5, fill: '#1E3A8A'}}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="pt-4 border-t border-stone-200 dark:border-neutral-800 grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 space-y-3">
              <h3 className="font-display text-base font-medium text-stone-950 dark:text-stone-100 text-balance">
                {data.analysis.headline}
              </h3>
              <p className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
                {data.analysis.pattern_analysis}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="space-y-1">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    Peak Risk · {data.analysis.peak_window.hour_label}
                  </div>
                  <p className="text-xs leading-relaxed text-stone-700 dark:text-stone-300">
                    {data.analysis.peak_window.reason}
                  </p>
                </div>
                <div className="space-y-1">
                  <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                    Best Dispersion · {data.analysis.cleanest_window.hour_label}
                  </div>
                  <p className="text-xs leading-relaxed text-stone-700 dark:text-stone-300">
                    {data.analysis.cleanest_window.reason}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-2.5 lg:border-l lg:border-stone-200 lg:dark:border-neutral-800 lg:pl-6">
              <div className="text-xs font-medium text-stone-500 dark:text-stone-400">
                Attributed Historic &amp; Meteorological Drivers
              </div>
              <ul className="divide-y divide-stone-100 dark:divide-neutral-800/80">
                {data.analysis.key_drivers.map((drv, idx) => (
                  <li key={`${drv.factor}-${idx}`} className="py-2 first:pt-0 last:pb-0 space-y-0.5">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-stone-900 dark:text-stone-100">
                        {drv.factor}
                      </span>
                      <span className={`font-mono font-medium shrink-0 ${impactTone(drv.impact)}`}>
                        {drv.impact} impact
                      </span>
                    </div>
                    <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                      {drv.detail}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
