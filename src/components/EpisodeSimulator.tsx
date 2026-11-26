import {useQuery} from '@tanstack/react-query';
import {ArrowDownRight, ArrowUpRight, Flame, RotateCcw, Wind} from 'lucide-react';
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
import {apiClient} from '../api/client';
import {displayLocalityName} from '../lib/aqi';
import {
  EPISODE_PRESETS,
  simulateAirQualityEpisode,
  type EpisodePresetId,
} from '../lib/episodeSimulator';
import {AqiBadge} from './AqiBadge';

interface EpisodeSimulatorProps {
  locality: string;
}

export function EpisodeSimulator({locality}: EpisodeSimulatorProps) {
  const [preset, setPreset] = useState<EpisodePresetId>('winter_inversion');
  const [emissionMultiplier, setEmissionMultiplier] = useState<number>(1.75);
  const [windSpeedKmh, setWindSpeedKmh] = useState<number>(4.5);

  const forecastQuery = useQuery({
    queryKey: ['forecast', locality],
    queryFn: () => apiClient.getForecast(locality, 48),
  });

  const activePresetMeta =
    EPISODE_PRESETS.find((p) => p.id === preset) ?? EPISODE_PRESETS[0];

  const handleSelectPreset = (nextId: EpisodePresetId) => {
    setPreset(nextId);
    const meta = EPISODE_PRESETS.find((p) => p.id === nextId);
    if (meta) {
      setEmissionMultiplier(meta.defaultEmissionMultiplier);
      setWindSpeedKmh(meta.defaultWindKmh);
    }
  };

  const simulation = useMemo(() => {
    const pts = forecastQuery.data?.points ?? [];
    return simulateAirQualityEpisode(pts, preset, emissionMultiplier, windSpeedKmh);
  }, [forecastQuery.data?.points, preset, emissionMultiplier, windSpeedKmh]);

  return (
    <section
      aria-label="What-If Episode and Festival Spike Simulator"
      className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
            Atmospheric Stress Test · {displayLocalityName(locality)}
          </div>
          <h2 className="font-display text-xl font-medium tracking-tight text-stone-950 dark:text-stone-100 mt-0.5">
            &ldquo;What-If&rdquo; Episode &amp; Festival Spike Simulator
          </h2>
          <p className="text-xs text-stone-600 dark:text-stone-400 mt-1 max-w-2xl leading-relaxed">
            {activePresetMeta.description}
          </p>
        </div>

        <button
          type="button"
          onClick={() => handleSelectPreset(preset)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 self-start shrink-0 transition-colors"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Scenario</span>
        </button>
      </div>

      {/* Scenario preset selector */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4 gap-2"
        role="group"
        aria-label="Pollution episode scenario presets"
      >
        {EPISODE_PRESETS.map((item) => {
          const active = preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectPreset(item.id)}
              className={`text-left px-3.5 py-2.5 rounded-sm border transition-colors ${
                active
                  ? 'border-[#1E3A8A] dark:border-blue-500 bg-[#1E3A8A]/5 dark:bg-blue-950/40'
                  : 'border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] hover:border-stone-300 dark:hover:border-neutral-700'
              }`}
            >
              <div
                className={`text-xs font-semibold ${
                  active
                    ? 'text-[#1E3A8A] dark:text-blue-300'
                    : 'text-stone-900 dark:text-stone-100'
                }`}
              >
                {item.shortLabel}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400 mt-0.5">
                {item.defaultEmissionMultiplier.toFixed(2)}× emit · {item.defaultWindKmh} km/h
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive sliders */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="sim-emission-slider"
              className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-300"
            >
              <Flame className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>Local Emission Multiplier</span>
            </label>
            <span className="font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-100">
              {emissionMultiplier.toFixed(2)}× baseline
            </span>
          </div>
          <input
            id="sim-emission-slider"
            type="range"
            min={0.6}
            max={3.5}
            step={0.05}
            value={emissionMultiplier}
            onChange={(e) => setEmissionMultiplier(Number(e.target.value))}
            className="w-full accent-[#1E3A8A]"
          />
          <div className="flex justify-between text-[10px] font-mono text-stone-500">
            <span>0.6× (Clean traffic)</span>
            <span>1.0× (Current)</span>
            <span>3.5× (Severe spike)</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label
              htmlFor="sim-wind-slider"
              className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-300"
            >
              <Wind className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
              <span>Simulated Wind Ventilation</span>
            </label>
            <span className="font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-100">
              {windSpeedKmh.toFixed(1)} km/h
            </span>
          </div>
          <input
            id="sim-wind-slider"
            type="range"
            min={2}
            max={28}
            step={0.5}
            value={windSpeedKmh}
            onChange={(e) => setWindSpeedKmh(Number(e.target.value))}
            className="w-full accent-[#1E3A8A]"
          />
          <div className="flex justify-between text-[10px] font-mono text-stone-500">
            <span>2 km/h (Stagnant)</span>
            <span>12 km/h (Breeze)</span>
            <span>28 km/h (Scouring)</span>
          </div>
        </div>
      </div>

      {/* KPI summary ribbon */}
      {!forecastQuery.isLoading && simulation.points.length > 0 && (
        <dl className="grid grid-cols-2 lg:grid-cols-4 border-y border-stone-200 dark:border-neutral-800 divide-y lg:divide-y-0 lg:divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Baseline 48h Peak
            </dt>
            <dd className="mt-1 flex items-center gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {simulation.baselinePeakAqi}
              </span>
              <AqiBadge aqi={simulation.baselinePeakAqi} size="sm" />
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Simulated Peak
            </dt>
            <dd className="mt-1 flex items-center gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {simulation.simulatedPeakAqi}
              </span>
              <span
                className={`text-xs font-mono tabular-nums font-semibold ${
                  simulation.peakDeltaAqi > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {simulation.peakDeltaAqi >= 0 ? `+${simulation.peakDeltaAqi}` : simulation.peakDeltaAqi}
              </span>
              <AqiBadge aqi={simulation.simulatedPeakAqi} size="sm" />
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Poor+ Exposure (&gt;200)
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {simulation.poorPlusHoursSimulated}h
              </span>
              <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                vs {simulation.poorPlusHoursBaseline}h base
              </span>
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Post-Peak Recovery
            </dt>
            <dd className="mt-1 text-sm font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-50">
              {simulation.recoveryLabel
                ? `${simulation.recoveryLabel} IST`
                : simulation.simulatedPeakAqi <= 100
                  ? 'Remains Satisfactory'
                  : 'Beyond 48h horizon'}
            </dd>
          </div>
        </dl>
      )}

      {forecastQuery.isLoading && (
        <div className="h-72 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
      )}

      {forecastQuery.error && (
        <div className="text-sm text-rose-600 dark:text-rose-400 py-6 text-center">
          Unable to load baseline forecast for simulation: {forecastQuery.error.message}
        </div>
      )}

      {/* Comparative 48h Chart */}
      {!forecastQuery.isLoading && !forecastQuery.error && simulation.points.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={simulation.points} margin={{top: 10, right: 14, left: 0, bottom: 0}}>
              <defs>
                <linearGradient id="simEpisodeFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#DC2626" stopOpacity={0.26} />
                  <stop offset="95%" stopColor="#DC2626" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.4} />
              <XAxis
                dataKey="label"
                tick={{fontSize: 11, fill: '#78716C'}}
                minTickGap={40}
                tickLine={false}
              />
              <YAxis
                tick={{fontSize: 11, fill: '#78716C'}}
                width={44}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#141413',
                  border: '1px solid #262626',
                  borderRadius: '2px',
                  fontSize: '12px',
                  color: '#F5F5F4',
                }}
                formatter={(value: unknown, name: unknown) => [
                  `${value} AQI`,
                  name === 'simulatedAqi' ? 'Simulated Episode' : 'Baseline Forecast',
                ]}
                labelFormatter={(lbl) => `${String(lbl)} IST`}
              />
              <ReferenceLine y={100} stroke="#98CB4F" strokeDasharray="4 4" />
              <ReferenceLine y={200} stroke="#FF9933" strokeDasharray="4 4" />
              <ReferenceLine y={300} stroke="#CC0033" strokeDasharray="4 4" />
              <Area
                type="monotone"
                dataKey="simulatedAqi"
                stroke="#DC2626"
                strokeWidth={2.2}
                fill="url(#simEpisodeFill)"
              />
              <Line
                type="monotone"
                dataKey="baselineAqi"
                stroke="#1E3A8A"
                strokeWidth={1.8}
                strokeDasharray="5 4"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* CPCB Category Transitions Timeline */}
      {simulation.transitions.length > 0 && (
        <div className="space-y-2.5 pt-1">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-mono uppercase tracking-wider text-stone-600 dark:text-stone-400">
              Projected CPCB Category Transitions
            </h3>
            <span className="text-[11px] font-mono text-stone-500">
              Peak around {simulation.peakLabel} IST
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {simulation.transitions.map((tr, idx) => (
              <div
                key={`${tr.ts}-${idx}`}
                className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 py-2.5 space-y-1"
              >
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  <span>{tr.label} IST</span>
                  {tr.direction === 'worsening' ? (
                    <ArrowUpRight className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400" />
                  ) : (
                    <ArrowDownRight className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                </div>
                <div className="text-xs font-medium text-stone-900 dark:text-stone-100">
                  {tr.fromCategory} → <span className="font-semibold">{tr.toCategory}</span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-400">
                  {tr.simulatedAqi} AQI
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
