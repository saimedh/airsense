import {useMemo, useState} from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {HistoryDailyPoint, HistoryResponse} from '../api/client';
import {formatIstHour} from '../lib/aqi';
import {CPCB_TEXT_ON_BG, type CpcbCategory} from '../styles/tokens';

interface HistoricalAqiChartProps {
  history?: HistoryResponse;
  isLoading: boolean;
  error: Error | null;
}

type ViewMode = 'daily' | 'heatmap' | 'diurnal' | 'hourly';

export function HistoricalAqiChart({history, isLoading, error}: HistoricalAqiChartProps) {
  const [viewMode, setViewMode] = useState<ViewMode>('daily');
  const [selectedDay, setSelectedDay] = useState<HistoryDailyPoint | null>(null);

  const allDaily = useMemo(() => history?.daily ?? [], [history?.daily]);

  const daily7Data = useMemo(() => {
    return allDaily.slice(-7).map((d) => ({
      label: d.label,
      meanAqi: d.mean_aqi,
      minAqi: d.min_aqi,
      maxAqi: d.max_aqi,
      meanPm25: d.mean_pm25,
      category: d.category,
      color: d.color,
      samples: d.sample_count,
    }));
  }, [allDaily]);

  const hourlyData = useMemo(() => {
    return (history?.hourly ?? []).slice(-168).map((pt) => ({
      label: formatIstHour(pt.ts_utc),
      aqi: pt.aqi,
      pm25: pt.pm25,
      category: pt.category,
      color: pt.color,
    }));
  }, [history?.hourly]);

  const diurnalData = useMemo(() => {
    return (history?.diurnal_comparison ?? []).map((pt) => ({
      label: pt.label,
      weekdayAqi: pt.weekday_aqi,
      weekendAqi: pt.weekend_aqi,
      delta: pt.delta,
    }));
  }, [history?.diurnal_comparison]);

  const summary = history?.summary;
  const streaks = history?.streaks;
  const activeDayDetail = selectedDay ?? allDaily[allDaily.length - 1] ?? null;

  return (
    <section
      aria-label="Historical Almanac and 30-day air quality trends"
      className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="font-display text-lg font-medium tracking-tight text-stone-950 dark:text-stone-100">
            Historical Almanac &amp; {history?.days ?? 30}-Day Trends
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Observed CPCB AQI archive for {history?.locality ?? 'selected locality'} · 30-day
            calendar heatmap, clean-air streaks &amp; weekday vs. weekend traffic patterns
          </p>
        </div>

        <div
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] self-start"
          role="group"
          aria-label="Historical chart view selector"
        >
          {(
            [
              {id: 'daily', label: '7-Day Bars'},
              {id: 'heatmap', label: '30-Day Heatmap'},
              {id: 'diurnal', label: 'Weekday vs. Weekend'},
              {id: 'hourly', label: 'Hourly (168h)'},
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setViewMode(tab.id)}
              className={`px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                viewMode === tab.id
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {!isLoading && !error && summary && summary.mean_aqi !== null && (
        <dl className="mb-5 grid grid-cols-2 lg:grid-cols-4 border-y border-stone-200 dark:border-neutral-800 divide-y lg:divide-y-0 lg:divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              {history?.days ?? 30}-Day Mean AQI
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {summary.mean_aqi}
              </span>
              <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                {summary.min_aqi ?? '—'}–{summary.max_aqi ?? '—'}
              </span>
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Cleanest Day
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {summary.cleanest_day_aqi ?? '—'} AQI
              </span>
              <span className="text-xs text-stone-600 dark:text-stone-300">
                {summary.cleanest_day_label ?? '—'}
              </span>
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Highest Peak
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {summary.peak_day_aqi ?? '—'} AQI
              </span>
              <span className="text-xs text-stone-600 dark:text-stone-300">
                {summary.peak_day_label ?? '—'}
              </span>
            </dd>
          </div>

          <div className="px-4 py-3">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Clean Streak (≤100)
            </dt>
            <dd className="mt-1 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-xl font-semibold text-stone-950 dark:text-stone-50">
                {streaks ? `${streaks.longest_clean_streak}d best` : '—'}
              </span>
              {streaks && (
                <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  {streaks.current_clean_streak}d active
                </span>
              )}
            </dd>
          </div>
        </dl>
      )}

      {error && (
        <div className="text-sm text-rose-600 dark:text-rose-400 py-8 text-center">
          Unable to load historical trends: {error.message}
        </div>
      )}

      {isLoading && (
        <div className="h-72 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
      )}

      {!isLoading && !error && allDaily.length === 0 && (
        <div className="py-12 text-center text-sm text-stone-500 dark:text-stone-400">
          No historical observations available for this locality.
        </div>
      )}

      {/* VIEW 1: 7-DAY DAILY SUMMARY */}
      {!isLoading && !error && viewMode === 'daily' && daily7Data.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={daily7Data} margin={{top: 10, right: 14, left: 0, bottom: 0}}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.45} />
              <XAxis dataKey="label" tick={{fontSize: 11, fill: '#78716C'}} tickLine={false} />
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
                formatter={(value: unknown, name: unknown) => {
                  if (name === 'meanAqi') return [`${value} AQI`, 'Daily Mean'];
                  if (name === 'maxAqi') return [`${value} AQI`, 'Daily Peak'];
                  return [String(value), String(name)];
                }}
                labelFormatter={(lbl) => `${String(lbl)} (IST)`}
              />
              <ReferenceLine y={100} stroke="#98CB4F" strokeDasharray="4 4" />
              <ReferenceLine y={200} stroke="#FF9933" strokeDasharray="4 4" />
              <Bar dataKey="meanAqi" radius={[2, 2, 0, 0]} maxBarSize={42}>
                {daily7Data.map((entry) => (
                  <Cell key={entry.label} fill={entry.color} fillOpacity={0.85} />
                ))}
              </Bar>
              <Line
                type="monotone"
                dataKey="maxAqi"
                stroke="#1E3A8A"
                strokeWidth={2}
                dot={{r: 3.5, fill: '#1E3A8A', strokeWidth: 0}}
                activeDot={{r: 5, fill: '#1E3A8A'}}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* VIEW 2: 30-DAY CALENDAR HEATMAP */}
      {!isLoading && !error && viewMode === 'heatmap' && allDaily.length > 0 && (
        <div className="space-y-4">
          {streaks && (
            <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-stone-600 dark:text-stone-300">
              <span>
                Good / Satisfactory:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {streaks.good_or_satisfactory_days}d
                </strong>
              </span>
              <span>·</span>
              <span>
                Moderate:{' '}
                <strong className="text-amber-600 dark:text-amber-400">
                  {streaks.moderate_days}d
                </strong>
              </span>
              <span>·</span>
              <span>
                Poor+: <strong className="text-rose-600 dark:text-rose-400">{streaks.poor_plus_days}d</strong>
              </span>
            </div>
          )}

          <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-10 gap-2">
            {allDaily.map((day) => {
              const isSelected = activeDayDetail?.date_ist === day.date_ist;
              const textColor =
                CPCB_TEXT_ON_BG[day.category as CpcbCategory] ?? '#0F172A';
              return (
                <button
                  key={day.date_ist}
                  type="button"
                  onClick={() => setSelectedDay(day)}
                  style={{backgroundColor: day.color, color: textColor}}
                  className={`rounded-sm p-2 text-left transition-transform hover:-translate-y-0.5 ${
                    isSelected ? 'ring-2 ring-stone-950 dark:ring-white ring-offset-1' : ''
                  }`}
                >
                  <div className="text-[10px] font-mono opacity-85 truncate">{day.label}</div>
                  <div className="font-mono tabular-nums text-base font-bold leading-tight mt-0.5">
                    {day.mean_aqi}
                  </div>
                  <div className="text-[9px] uppercase tracking-wide opacity-80 truncate">
                    {day.category}
                  </div>
                </button>
              );
            })}
          </div>

          {activeDayDetail && (
            <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="font-medium text-stone-950 dark:text-stone-100">
                {activeDayDetail.label} ({activeDayDetail.date_ist}) ·{' '}
                <span className="font-semibold">{activeDayDetail.category}</span>
              </div>
              <div className="font-mono tabular-nums text-stone-600 dark:text-stone-300 flex flex-wrap items-center gap-4">
                <span>Mean: {activeDayDetail.mean_aqi} AQI</span>
                <span>
                  Range: {activeDayDetail.min_aqi}–{activeDayDetail.max_aqi} AQI
                </span>
                <span>Mean PM2.5: {activeDayDetail.mean_pm25} µg/m³</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: WEEKDAY VS WEEKEND DIURNAL TRAFFIC PATTERN */}
      {!isLoading && !error && viewMode === 'diurnal' && diurnalData.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={diurnalData} margin={{top: 10, right: 14, left: 0, bottom: 0}}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.45} />
              <XAxis
                dataKey="label"
                tick={{fontSize: 11, fill: '#78716C'}}
                minTickGap={20}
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
                  name === 'weekdayAqi' ? 'Weekday Mean (Mon–Fri)' : 'Weekend Mean (Sat–Sun)',
                ]}
                labelFormatter={(lbl) => `${String(lbl)} IST`}
              />
              <Legend wrapperStyle={{fontSize: '12px'}} />
              <ReferenceLine y={100} stroke="#98CB4F" strokeDasharray="4 4" />
              <Line
                type="monotone"
                dataKey="weekdayAqi"
                name="Weekday (Mon–Fri)"
                stroke="#1E3A8A"
                strokeWidth={2.4}
                dot={false}
              />
              <Line
                type="monotone"
                dataKey="weekendAqi"
                name="Weekend (Sat–Sun)"
                stroke="#D97706"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* VIEW 4: HOURLY 168H */}
      {!isLoading && !error && viewMode === 'hourly' && hourlyData.length > 0 && (
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={hourlyData} margin={{top: 10, right: 14, left: 0, bottom: 0}}>
              <defs>
                <linearGradient id="histAqiFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.45} />
              <XAxis
                dataKey="label"
                tick={{fontSize: 11, fill: '#78716C'}}
                minTickGap={42}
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
                formatter={(value: unknown) => [`${value} AQI`, 'Observed CPCB AQI']}
                labelFormatter={(lbl) => `${String(lbl)} IST`}
              />
              <ReferenceLine y={100} stroke="#98CB4F" strokeDasharray="4 4" />
              <ReferenceLine y={200} stroke="#FF9933" strokeDasharray="4 4" />
              <Area
                type="monotone"
                dataKey="aqi"
                stroke="#1E3A8A"
                strokeWidth={2}
                fill="url(#histAqiFill)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-stone-500 dark:text-stone-400">
        {viewMode === 'daily' && (
          <>
            <span>Bars: Past 7-day daily mean AQI (CPCB color)</span>
            <span aria-hidden="true">·</span>
            <span>Line: Daily peak hourly AQI</span>
          </>
        )}
        {viewMode === 'heatmap' && (
          <span>
            Click any date tile to inspect min/mean/max AQI and fine particulate loading over the
            past 30 days.
          </span>
        )}
        {viewMode === 'diurnal' && (
          <span>
            Compares 24-hour IST commuter profiles on weekdays vs. weekends across the 30-day
            archive to expose traffic-hour surges.
          </span>
        )}
        {viewMode === 'hourly' && (
          <>
            <span>Continuous 7-day hourly observed CPCB AQI curve</span>
            <span aria-hidden="true">·</span>
            <span>Dashed lines: 100 (Satisfactory) &amp; 200 (Moderate)</span>
          </>
        )}
      </div>
    </section>
  );
}
