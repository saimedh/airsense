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
import type {ForecastResponse, TrendPoint} from '../api/client';
import {formatIstHour} from '../lib/aqi';

interface ForecastChartProps {
  forecast?: ForecastResponse;
  trend24h?: TrendPoint[];
  isLoading: boolean;
  error: Error | null;
}

interface ForecastChartRow {
  ts: string;
  label: string;
  observed: number | null;
  predicted: number | null;
  p10: number | null;
  p90: number | null;
  bandBase: number | null;
  bandSpread: number | null;
  confidenceLabel: string | null;
  inversionRisk: string | null;
  boundaryLayerM: number | null;
}

export function ForecastChart({forecast, trend24h = [], isLoading, error}: ForecastChartProps) {
  const [metric, setMetric] = useState<'aqi' | 'pm25'>('aqi');
  const [showBands, setShowBands] = useState<boolean>(true);

  const chartData = useMemo<ForecastChartRow[]>(() => {
    const obsRows: ForecastChartRow[] = trend24h.slice(-12).map((t) => ({
      ts: t.ts_utc,
      label: formatIstHour(t.ts_utc),
      observed: metric === 'aqi' ? t.aqi : t.pm25,
      predicted: null,
      p10: null,
      p90: null,
      bandBase: null,
      bandSpread: null,
      confidenceLabel: null,
      inversionRisk: null,
      boundaryLayerM: null,
    }));

    const predRows: ForecastChartRow[] = (forecast?.points ?? []).map((p) => {
      const p50 = metric === 'aqi' ? p.aqi : p.pm25_pred;
      const p10Raw =
        metric === 'aqi'
          ? (p.aqi_p10 ?? Math.max(0, Math.round(p.aqi * 0.85)))
          : (p.pm25_p10 ?? Math.round(p.pm25_pred * 0.85 * 10) / 10);
      const p90Raw =
        metric === 'aqi'
          ? (p.aqi_p90 ?? Math.min(500, Math.round(p.aqi * 1.18)))
          : (p.pm25_p90 ?? Math.round(p.pm25_pred * 1.18 * 10) / 10);
      const low = Math.min(p10Raw, p50);
      const high = Math.max(p90Raw, p50);

      return {
        ts: p.target_ts,
        label: formatIstHour(p.target_ts),
        observed: null,
        predicted: p50,
        p10: low,
        p90: high,
        bandBase: low,
        bandSpread: Math.round((high - low) * 10) / 10,
        confidenceLabel: p.confidence_label ?? 'Moderate',
        inversionRisk: p.inversion_risk ?? 'Low',
        boundaryLayerM: p.boundary_layer_m ?? null,
      };
    });

    return [...obsRows, ...predRows];
  }, [forecast?.points, trend24h, metric]);

  const uncertaintyStats = useMemo(() => {
    const pts = forecast?.points ?? [];
    if (pts.length === 0) return null;
    let highConf = 0;
    let volatileHrs = 0;
    let highInversionHrs = 0;
    let minBlh: number | null = null;

    for (const p of pts) {
      if (p.confidence_label === 'High') highConf += 1;
      if (p.confidence_label === 'Volatile') volatileHrs += 1;
      if (p.inversion_risk === 'High') highInversionHrs += 1;
      if (typeof p.boundary_layer_m === 'number') {
        minBlh = minBlh === null ? p.boundary_layer_m : Math.min(minBlh, p.boundary_layer_m);
      }
    }
    return {highConf, volatileHrs, highInversionHrs, minBlh, total: pts.length};
  }, [forecast?.points]);

  const unit = metric === 'aqi' ? 'AQI' : 'µg/m³';

  return (
    <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-stone-950 dark:text-stone-100">
            48-Hour Air Quality Trajectory &amp; Uncertainty Bands
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            12h observed baseline + 48h P50 median forecast with P10–P90 confidence intervals
            {forecast ? ` · Model ${forecast.model_version}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setShowBands((v) => !v)}
            aria-pressed={showBands}
            className={`px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors whitespace-nowrap ${
              showBands
                ? 'border-[#1E3A8A] dark:border-blue-500 bg-[#1E3A8A]/10 dark:bg-blue-950/50 text-[#1E3A8A] dark:text-blue-300'
                : 'border-stone-300 dark:border-neutral-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800'
            }`}
          >
            P10–P90 Band {showBands ? 'On' : 'Off'}
          </button>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-sm bg-stone-100 dark:bg-neutral-800"
            role="group"
            aria-label="Chart metric selector"
          >
            <button
              type="button"
              onClick={() => setMetric('aqi')}
              className={`px-3 py-1 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                metric === 'aqi'
                  ? 'bg-white dark:bg-[#141413] text-stone-950 dark:text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              CPCB AQI
            </button>
            <button
              type="button"
              onClick={() => setMetric('pm25')}
              className={`px-3 py-1 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                metric === 'pm25'
                  ? 'bg-white dark:bg-[#141413] text-stone-950 dark:text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              PM2.5 (µg/m³)
            </button>
          </div>
        </div>
      </div>

      {!isLoading && !error && uncertaintyStats && (
        <dl className="mb-4 grid grid-cols-1 sm:grid-cols-3 border-y border-stone-200 dark:border-neutral-800 divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
          <div className="px-4 py-2.5">
            <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              High-Confidence Windows
            </dt>
            <dd className="mt-0.5 text-sm font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-50">
              {uncertaintyStats.highConf} of {uncertaintyStats.total} hrs
            </dd>
          </div>
          <div className="px-4 py-2.5">
            <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Volatile / Wide-Spread Hours
            </dt>
            <dd className="mt-0.5 text-sm font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-50">
              {uncertaintyStats.volatileHrs} hrs
              {uncertaintyStats.highInversionHrs > 0
                ? ` (${uncertaintyStats.highInversionHrs}h high inversion)`
                : ''}
            </dd>
          </div>
          <div className="px-4 py-2.5">
            <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Min Mixing Height (BLH)
            </dt>
            <dd className="mt-0.5 text-sm font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-50">
              {uncertaintyStats.minBlh !== null ? `${uncertaintyStats.minBlh} m` : '—'}
            </dd>
          </div>
        </dl>
      )}

      {error && (
        <div className="h-72 flex items-center justify-center text-sm text-rose-600 dark:text-rose-400">
          Failed to load forecast: {error.message}
        </div>
      )}

      {isLoading && !forecast && (
        <div className="h-72 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
      )}

      {!isLoading && !error && chartData.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{top: 8, right: 12, left: 0, bottom: 0}}>
              <defs>
                <linearGradient id="obsFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#78716C" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#78716C" stopOpacity={0.02} />
                </linearGradient>
                <linearGradient id="confBandFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1E3A8A" stopOpacity={0.22} />
                  <stop offset="100%" stopColor="#1E3A8A" stopOpacity={0.1} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.45} />
              <XAxis
                dataKey="label"
                tick={{fontSize: 11, fill: '#78716C'}}
                minTickGap={36}
                tickLine={false}
              />
              <YAxis
                tick={{fontSize: 11, fill: '#78716C'}}
                width={44}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                content={({active, payload, label}) => {
                  if (!active || !payload || payload.length === 0) return null;
                  const row = payload[0]?.payload as ForecastChartRow | undefined;
                  if (!row) return null;
                  return (
                    <div className="rounded-sm border border-neutral-800 bg-[#141413] px-3 py-2 text-xs text-stone-100 shadow-lg space-y-1">
                      <div className="font-mono text-[11px] text-stone-400">
                        {String(label)} IST
                      </div>
                      {row.observed !== null && (
                        <div className="font-mono tabular-nums">
                          Observed: <strong>{row.observed} {unit}</strong>
                        </div>
                      )}
                      {row.predicted !== null && (
                        <>
                          <div className="font-mono tabular-nums">
                            P50 Median: <strong>{row.predicted} {unit}</strong>
                          </div>
                          {row.p10 !== null && row.p90 !== null && (
                            <div className="font-mono tabular-nums text-blue-300">
                              P10–P90 Band: {row.p10} – {row.p90} {unit}
                            </div>
                          )}
                          <div className="text-[11px] text-stone-300 pt-0.5 border-t border-neutral-800 flex items-center gap-2">
                            <span>Confidence: {row.confidenceLabel}</span>
                            <span>·</span>
                            <span>Inversion: {row.inversionRisk}</span>
                          </div>
                          {row.boundaryLayerM !== null && (
                            <div className="text-[11px] font-mono tabular-nums text-stone-400">
                              Mixing layer: {row.boundaryLayerM} m
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                }}
              />
              <ReferenceLine
                y={metric === 'aqi' ? 100 : 60}
                stroke="#98CB4F"
                strokeDasharray="4 4"
              />
              <ReferenceLine
                y={metric === 'aqi' ? 200 : 90}
                stroke="#FF9933"
                strokeDasharray="4 4"
              />

              {/* Observed recent 12h */}
              <Area
                type="monotone"
                dataKey="observed"
                stroke="#78716C"
                strokeWidth={1.8}
                fill="url(#obsFill)"
                connectNulls={false}
              />

              {/* Stacked P10–P90 Shaded Confidence Band */}
              {showBands && (
                <Area
                  type="monotone"
                  dataKey="bandBase"
                  stackId="uncertainty"
                  stroke="none"
                  fill="transparent"
                  connectNulls={false}
                  isAnimationActive={false}
                />
              )}
              {showBands && (
                <Area
                  type="monotone"
                  dataKey="bandSpread"
                  stackId="uncertainty"
                  stroke="#93C5FD"
                  strokeWidth={0.8}
                  strokeDasharray="2 2"
                  fill="url(#confBandFill)"
                  connectNulls={false}
                />
              )}

              {/* P50 Forecast Median */}
              <Line
                type="monotone"
                dataKey="predicted"
                stroke="#1E3A8A"
                strokeWidth={2.4}
                dot={false}
                activeDot={{r: 4, fill: '#1E3A8A'}}
                connectNulls={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-stone-400">
        <span>
          Shaded cobalt ribbon: P10–P90 forecast uncertainty (widens during nocturnal boundary-layer
          inversions)
        </span>
        <span aria-hidden="true">·</span>
        <span>
          Dashed limits: {metric === 'aqi' ? '100 (Satisfactory) & 200 (Moderate)' : '60 & 90 µg/m³'}
        </span>
      </div>
    </section>
  );
}
