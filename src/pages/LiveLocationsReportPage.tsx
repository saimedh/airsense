import {useQuery} from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Compass,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  LocateFixed,
  RefreshCw,
  Search,
  Wind,
} from 'lucide-react';
import {useMemo, useState} from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {apiClient, type StationScope, type StationSummary} from '../api/client';
import {AqiBadge} from '../components/AqiBadge';
import {LocationSearchControl} from '../components/LocationSearchControl';
import {useGeolocation} from '../hooks/useGeolocation';
import {formatIstDateTime} from '../lib/aqi';

interface LiveLocationsReportPageProps {
  onSelectLocalityForDashboard: (localityName: string) => void;
}

type CategoryFilter = 'all' | 'clean' | 'moderate' | 'poor';
type SortKey = 'name' | 'aqi' | 'pm25' | 'pm10' | 'no2' | 'o3' | 'delta' | 'wind';

const SCOPE_OPTIONS: ReadonlyArray<{id: StationScope; label: string; subtitle: string}> = [
  {id: 'hyderabad', label: 'Hyderabad (8)', subtitle: '8 Hyderabad metropolitan monitoring zones'},
  {id: 'india', label: 'India Metros (10)', subtitle: '10 major Indian metropolitan corridors'},
  {id: 'global', label: 'Global Cities (8)', subtitle: '8 international reference cities'},
  {id: 'all', label: 'All Locations (26)', subtitle: 'All 26 Hyderabad, Indian & global stations'},
];

function cleanStationName(name: string): string {
  return name.replace(/\s*\(Open-Meteo Proxy\)\s*/i, '').trim();
}

function MiniSparkline({values, color}: {values: number[]; color: string}) {
  if (!values || values.length < 2) {
    return <span className="text-[11px] font-mono text-stone-400">—</span>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const width = 64;
  const height = 22;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 2 - ((v - min) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="overflow-visible shrink-0"
      aria-hidden="true"
    >
      <polyline
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function LiveLocationsReportPage({
  onSelectLocalityForDashboard,
}: LiveLocationsReportPageProps) {
  const [scope, setScope] = useState<StationScope>('all');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [search, setSearch] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('aqi');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const {coords, isLocating, error: geoError, requestGps, clearGps} = useGeolocation();

  const gpsAirQuery = useQuery({
    queryKey: ['gps-live-air', coords?.lat, coords?.lon],
    queryFn: () => apiClient.reverseGeocodeGps(coords!.lat, coords!.lon),
    enabled: coords !== null,
    refetchInterval: autoRefresh ? 60_000 : false,
  });

  const stationsQuery = useQuery({
    queryKey: ['stations', scope, coords?.lat ?? null, coords?.lon ?? null],
    queryFn: () =>
      apiClient.getStations({
        scope,
        lat: coords?.lat,
        lon: coords?.lon,
      }),
    refetchInterval: autoRefresh ? 60_000 : false,
  });

  const stations = stationsQuery.data?.stations ?? [];
  const cityReport = stationsQuery.data?.city_report;
  const activeScopeMeta = SCOPE_OPTIONS.find((s) => s.id === scope) ?? SCOPE_OPTIONS[0];

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = stations.filter((st) => {
      const name = cleanStationName(st.name).toLowerCase();
      if (q && !name.includes(q) && !(st.dominant_pollutant ?? '').toLowerCase().includes(q)) {
        return false;
      }
      const aqi = st.latest_aqi;
      if (categoryFilter === 'clean') return aqi !== null && aqi <= 100;
      if (categoryFilter === 'moderate') return aqi !== null && aqi > 100 && aqi <= 200;
      if (categoryFilter === 'poor') return aqi !== null && aqi > 200;
      return true;
    });

    const getVal = (st: StationSummary, key: SortKey): number | string => {
      if (key === 'name') return cleanStationName(st.name);
      if (key === 'aqi') return st.latest_aqi ?? -1;
      if (key === 'pm25') return st.latest_pm25 ?? -1;
      if (key === 'pm10') return st.latest_pm10 ?? -1;
      if (key === 'no2') return st.latest_no2 ?? -1;
      if (key === 'o3') return st.latest_o3 ?? -1;
      if (key === 'delta') return st.aqi_delta_3h ?? 0;
      if (key === 'wind') return st.wind_speed_kmh ?? -1;
      return 0;
    };

    return [...list].sort((a, b) => {
      // Pin live GPS station at the top regardless of sort column
      if (a.id.startsWith('gps:')) return -1;
      if (b.id.startsWith('gps:')) return 1;
      const va = getVal(a, sortKey);
      const vb = getVal(b, sortKey);
      const cmp =
        typeof va === 'string' && typeof vb === 'string'
          ? va.localeCompare(vb)
          : Number(va) - Number(vb);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [stations, search, categoryFilter, sortKey, sortDir]);

  const chartData = useMemo(() => {
    return [...stations]
      .filter((s) => s.latest_aqi !== null)
      .sort((a, b) => (b.latest_aqi ?? 0) - (a.latest_aqi ?? 0))
      .slice(0, 14)
      .map((s) => ({
        name: cleanStationName(s.name),
        aqi: s.latest_aqi ?? 0,
        pm25: s.latest_pm25 ?? 0,
        color: s.latest_color ?? '#1E3A8A',
        category: s.latest_category ?? 'N/A',
      }));
  }, [stations]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  const handleInspectStation = (st: StationSummary) => {
    const name = cleanStationName(st.name);
    if (st.id.startsWith('gps:')) {
      const cleanLabel = name.replace(/\s*\(Your GPS\)\s*$/i, '').replace(/^Your GPS\s*·\s*/i, '');
      onSelectLocalityForDashboard(`gps:${st.lat.toFixed(4)},${st.lon.toFixed(4)}|${cleanLabel}`);
      return;
    }
    if (scope === 'hyderabad') {
      onSelectLocalityForDashboard(name);
      return;
    }
    onSelectLocalityForDashboard(`gps:${st.lat.toFixed(4)},${st.lon.toFixed(4)}|${name}`);
  };

  const handleDownloadCsv = () => {
    const headers = [
      'Locality',
      'Latitude',
      'Longitude',
      'CPCB AQI',
      'Category',
      'Dominant Pollutant',
      'PM2.5 (ug/m3)',
      'PM10 (ug/m3)',
      'NO2 (ug/m3)',
      'O3 (ug/m3)',
      '3h AQI Delta',
      '24h Min AQI',
      '24h Max AQI',
      'Wind Speed (km/h)',
      'Wind From',
      'Mixing Height BLH (m)',
      'Inversion Risk',
      'Temp (C)',
      'RH (%)',
      'Updated (IST)',
    ];
    const rows = filteredStations.map((s) => [
      cleanStationName(s.name),
      s.lat,
      s.lon,
      s.latest_aqi,
      s.latest_category,
      s.dominant_pollutant,
      s.latest_pm25,
      s.latest_pm10,
      s.latest_no2,
      s.latest_o3,
      s.aqi_delta_3h,
      s.min_24h_aqi,
      s.max_24h_aqi,
      s.wind_speed_kmh,
      s.wind_from_cardinal,
      s.boundary_layer_m,
      s.inversion_risk,
      s.temp_c,
      s.rh_pct,
      s.as_of ? formatIstDateTime(s.as_of) : '',
    ]);
    const csv = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `airsense-${scope}-live-report-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const gpsData = gpsAirQuery.data;

  return (
    <div className="space-y-6">
      {/* Header & Primary Report Actions */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
            Global &amp; Live GPS Atmospheric Bulletin
          </div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100 mt-0.5">
            Live Air Quality Report — All Locations &amp; GPS
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            {activeScopeMeta.subtitle} · Real-time CPCB AQI, particulates, trace gases, and
            boundary-layer conditions
            {stationsQuery.data?.as_of
              ? ` · Updated ${formatIstDateTime(stationsQuery.data.as_of)}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="h-3.5 w-3.5 rounded-sm border-stone-300 text-[#1E3A8A]"
            />
            <span>Auto-Refresh (60s)</span>
          </label>

          <button
            type="button"
            onClick={() => void stationsQuery.refetch()}
            disabled={stationsQuery.isFetching}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${stationsQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Sync Live</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={filteredStations.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download CSV</span>
          </button>
        </div>
      </div>

      {/* Live GPS Air Conditions Dossier + Instant Global City Lookup */}
      <section
        aria-label="Live GPS Air Quality Check"
        className="rounded-sm border border-[#1E3A8A]/30 dark:border-blue-800/70 bg-white dark:bg-[#141413] p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Your Live GPS Air Conditions</span>
            </div>
            <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
              {gpsData
                ? gpsData.label
                : coords
                  ? `Resolving GPS (${coords.lat.toFixed(4)}°, ${coords.lon.toFixed(4)}°)…`
                  : 'Check Real-Time Air Quality at Your Exact GPS Location'}
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {coords
                ? `GPS Lock: ${coords.lat.toFixed(4)}°, ${coords.lon.toFixed(4)}° (±${coords.accuracyM} m) · Pinned as row #1 in the live ledger below`
                : 'Uses your browser geolocation API to fetch live CPCB AQI, PM2.5, PM10, NO₂, O₃, wind, and mixing height for your exact coordinates.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void requestGps()}
              disabled={isLocating || gpsAirQuery.isFetching}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isLocating || gpsAirQuery.isFetching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isLocating
                  ? 'Acquiring GPS…'
                  : coords
                    ? 'Refresh My GPS'
                    : 'Check My GPS Location'}
              </span>
            </button>

            {gpsData && (
              <button
                type="button"
                onClick={() => onSelectLocalityForDashboard(gpsData.location_token)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap"
              >
                <span>Open 48h Forecast</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {coords && (
              <button
                type="button"
                onClick={clearGps}
                className="px-3 py-2 rounded-sm text-xs text-stone-500 dark:text-stone-400 hover:text-stone-950 dark:hover:text-stone-100 transition-colors"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {geoError && (
          <div className="rounded-sm border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
            {geoError}
          </div>
        )}

        {gpsData && (
          <dl className="grid grid-cols-2 md:grid-cols-5 border-t border-stone-200 dark:border-neutral-800 pt-4 gap-4">
            <div>
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Live GPS AQI
              </dt>
              <dd className="mt-1 flex items-center gap-2">
                <span className="font-mono tabular-nums text-2xl font-bold text-stone-950 dark:text-stone-50">
                  {gpsData.aqi}
                </span>
                <AqiBadge aqi={gpsData.aqi} size="sm" />
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                PM2.5 · PM10
              </dt>
              <dd className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100">
                {gpsData.pm25.toFixed(1)} · {gpsData.pm10 !== null ? gpsData.pm10.toFixed(1) : '—'}{' '}
                <span className="text-[11px] font-normal text-stone-500">µg/m³</span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                NO₂ · O₃ Gases
              </dt>
              <dd className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100">
                {gpsData.no2 !== null ? gpsData.no2.toFixed(1) : '—'} ·{' '}
                {gpsData.o3 !== null ? gpsData.o3.toFixed(0) : '—'}{' '}
                <span className="text-[11px] font-normal text-stone-500">µg/m³</span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Wind &amp; Temp
              </dt>
              <dd className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100 inline-flex items-center gap-1.5">
                <Wind className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                <span>
                  {gpsData.wind_speed_kmh !== null
                    ? `${gpsData.wind_speed_kmh} km/h ${gpsData.wind_from_cardinal ?? ''}`
                    : '—'}
                  {gpsData.temp_c !== null ? ` · ${gpsData.temp_c}°C` : ''}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Mixing Height
              </dt>
              <dd className="mt-1.5 font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100 inline-flex items-center gap-1.5">
                <Compass className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                <span>
                  {gpsData.boundary_layer_m !== null ? `${gpsData.boundary_layer_m} m` : '—'} ·{' '}
                  {gpsData.inversion_risk} Inv
                </span>
              </dd>
            </div>
          </dl>
        )}

        <div className="pt-3 border-t border-stone-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 text-xs text-stone-600 dark:text-stone-300">
            <Globe className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0" aria-hidden="true" />
            <span>Inspect any other city worldwide (opens full 48h forecast &amp; health plan):</span>
          </div>
          <LocationSearchControl
            locality=""
            onSelectLocation={(token) => onSelectLocalityForDashboard(token)}
            placeholder="Jump to any city (e.g. Mumbai, London, Tokyo)…"
            showSubmitButton
            className="w-full sm:w-96"
          />
        </div>
      </section>

      {/* Regional Scope Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Location coverage scope"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413]"
        >
          {SCOPE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={scope === opt.id}
              onClick={() => setScope(opt.id)}
              className={`px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                scope === opt.id
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* 4-Column Executive Summary Ribbon */}
      {!stationsQuery.isLoading && cityReport && (
        <dl className="grid grid-cols-2 lg:grid-cols-4 border border-stone-200 dark:border-neutral-800 rounded-sm divide-y lg:divide-y-0 lg:divide-x divide-stone-200 dark:divide-neutral-800 bg-white dark:bg-[#141413]">
          <div className="px-4 py-3.5">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Network Mean AQI
            </dt>
            <dd className="mt-1.5 flex items-center gap-2.5">
              <span className="font-mono tabular-nums text-2xl font-semibold text-stone-950 dark:text-stone-50">
                {cityReport.city_mean_aqi ?? '—'}
              </span>
              {cityReport.city_mean_aqi !== null && (
                <AqiBadge aqi={cityReport.city_mean_aqi} size="sm" />
              )}
            </dd>
          </div>

          <div className="px-4 py-3.5">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Cleanest Location Now
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-2xl font-semibold text-emerald-700 dark:text-emerald-400">
                {cityReport.cleanest_aqi ?? '—'}
              </span>
              <span className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate">
                {cityReport.cleanest_locality ?? '—'}
              </span>
            </dd>
          </div>

          <div className="px-4 py-3.5">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Highest Pollution Now
            </dt>
            <dd className="mt-1.5 flex items-baseline gap-2">
              <span className="font-mono tabular-nums text-2xl font-semibold text-amber-700 dark:text-amber-400">
                {cityReport.worst_aqi ?? '—'}
              </span>
              <span className="text-xs font-medium text-stone-800 dark:text-stone-200 truncate">
                {cityReport.worst_locality ?? '—'}
              </span>
            </dd>
          </div>

          <div className="px-4 py-3.5">
            <dt className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Network CPCB Spread
            </dt>
            <dd className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-stone-700 dark:text-stone-300">
              <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                {cityReport.good_or_satisfactory_count} Clean
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                {cityReport.moderate_count} Mod
              </span>
              <span aria-hidden="true">·</span>
              <span className="text-rose-700 dark:text-rose-400 font-semibold">
                {cityReport.poor_plus_count} Poor+
              </span>
            </dd>
          </div>
        </dl>
      )}

      {/* Filter & Search Toolbar + Live Full-Width Ledger Table */}
      <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] overflow-hidden">
        <div className="p-4 border-b border-stone-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
          <div className="relative flex-1 max-w-xs">
            <Search
              className="h-3.5 w-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter table by city or pollutant…"
              aria-label="Filter locations"
              className="w-full pl-8 pr-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] text-xs text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
            />
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] self-start"
            role="group"
            aria-label="Filter by CPCB air quality band"
          >
            {(
              [
                {id: 'all', label: `All (${stations.length})`},
                {id: 'clean', label: 'Good / Sat (≤100)'},
                {id: 'moderate', label: 'Moderate (101–200)'},
                {id: 'poor', label: 'Poor+ (>200)'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setCategoryFilter(opt.id)}
                className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === opt.id
                    ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {stationsQuery.isLoading && (
          <div className="p-6 space-y-3 animate-pulse">
            {Array.from({length: 6}).map((_, i) => (
              <div key={i} className="h-10 rounded-sm bg-stone-100 dark:bg-neutral-800" />
            ))}
          </div>
        )}

        {stationsQuery.error && (
          <div className="p-6 text-center text-sm text-rose-600 dark:text-rose-400">
            Unable to load live report: {stationsQuery.error.message}
          </div>
        )}

        {!stationsQuery.isLoading && !stationsQuery.error && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-stone-200 dark:border-neutral-800 text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                  <th className="py-3 px-4 font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>Location</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('aqi')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>Live AQI</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('delta')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>3h Trend / 12h</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('pm25')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>PM2.5</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('pm10')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>PM10</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('no2')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>NO₂ · O₃</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium">
                    <button
                      type="button"
                      onClick={() => handleSort('wind')}
                      className="inline-flex items-center gap-1 hover:text-stone-950 dark:hover:text-white"
                    >
                      <span>Atmosphere</span>
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="py-3 px-3 font-medium text-right">24h Range</th>
                  <th className="py-3 px-4 font-medium text-right">Forecast</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-neutral-800">
                {filteredStations.length === 0 && (
                  <tr>
                    <td
                      colSpan={9}
                      className="py-10 px-4 text-center text-sm text-stone-500 dark:text-stone-400"
                    >
                      No locations match your active search or CPCB filter.
                    </td>
                  </tr>
                )}

                {filteredStations.map((st) => {
                  const name = cleanStationName(st.name);
                  const delta = st.aqi_delta_3h ?? 0;
                  const isGpsRow = st.id.startsWith('gps:');
                  return (
                    <tr
                      key={st.id}
                      className={`transition-colors ${
                        isGpsRow
                          ? 'bg-[#1E3A8A]/5 dark:bg-blue-950/30 hover:bg-[#1E3A8A]/10 dark:hover:bg-blue-950/40'
                          : 'hover:bg-[#FAF9F6] dark:hover:bg-neutral-900/60'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-stone-950 dark:text-stone-100 text-sm flex items-center gap-1.5">
                          {isGpsRow && (
                            <LocateFixed
                              className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>{name}</span>
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                          Lead: {st.dominant_pollutant ?? 'PM2.5'} ·{' '}
                          {st.temp_c !== null && st.temp_c !== undefined ? `${st.temp_c}°C` : '—'}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono tabular-nums text-base font-bold text-stone-950 dark:text-stone-50 w-9">
                            {st.latest_aqi ?? '—'}
                          </span>
                          {st.latest_aqi !== null ? (
                            <AqiBadge aqi={st.latest_aqi} size="sm" />
                          ) : (
                            <span className="text-stone-400">Offline</span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono tabular-nums font-semibold w-10 ${
                              delta > 0
                                ? 'text-rose-600 dark:text-rose-400'
                                : delta < 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-stone-500 dark:text-stone-400'
                            }`}
                          >
                            {delta > 0 && <ArrowUp className="h-3 w-3" aria-hidden="true" />}
                            {delta < 0 && <ArrowDown className="h-3 w-3" aria-hidden="true" />}
                            <span>{delta > 0 ? `+${delta}` : delta}</span>
                          </span>
                          <MiniSparkline
                            values={st.sparkline_12h ?? []}
                            color={st.latest_color ?? '#1E3A8A'}
                          />
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-stone-900 dark:text-stone-100 font-medium whitespace-nowrap">
                        {st.latest_pm25 !== null ? `${st.latest_pm25.toFixed(1)}` : '—'}
                        <span className="text-[10px] text-stone-400 ml-0.5">µg/m³</span>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-stone-700 dark:text-stone-300 whitespace-nowrap">
                        {st.latest_pm10 !== null && st.latest_pm10 !== undefined
                          ? `${st.latest_pm10.toFixed(1)}`
                          : '—'}
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-stone-700 dark:text-stone-300 whitespace-nowrap">
                        {st.latest_no2 !== null && st.latest_no2 !== undefined
                          ? st.latest_no2.toFixed(1)
                          : '—'}{' '}
                        ·{' '}
                        {st.latest_o3 !== null && st.latest_o3 !== undefined
                          ? st.latest_o3.toFixed(0)
                          : '—'}
                      </td>

                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-stone-800 dark:text-stone-200">
                          {st.wind_speed_kmh !== null && st.wind_speed_kmh !== undefined
                            ? `${st.wind_speed_kmh} km/h ${st.wind_from_cardinal ?? ''}`
                            : '—'}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                          {st.boundary_layer_m !== null && st.boundary_layer_m !== undefined
                            ? `BLH ${st.boundary_layer_m}m`
                            : '—'}
                          {st.inversion_risk ? ` · ${st.inversion_risk} Inv` : ''}
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right font-mono tabular-nums text-stone-700 dark:text-stone-300 whitespace-nowrap">
                        {st.min_24h_aqi !== null &&
                        st.min_24h_aqi !== undefined &&
                        st.max_24h_aqi !== null &&
                        st.max_24h_aqi !== undefined
                          ? `${st.min_24h_aqi}–${st.max_24h_aqi}`
                          : '—'}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleInspectStation(st)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1E3A8A] dark:text-blue-400 hover:underline underline-offset-4"
                        >
                          <span>Inspect</span>
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Cross-Location Live AQI Comparison Chart */}
      {!stationsQuery.isLoading && chartData.length > 0 && (
        <section
          aria-label="Live AQI comparison across monitored locations"
          className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Spatial Comparison — Highest Live Particulate Load
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Top ranked live CPCB AQI readings in active scope ({activeScopeMeta.label})
              </p>
            </div>
            <div className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
              Dashed limits: 100 (Satisfactory) · 200 (Moderate)
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{top: 4, right: 24, left: 24, bottom: 4}}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.4} />
                <XAxis
                  type="number"
                  domain={[0, (dataMax: number) => Math.max(120, Math.ceil(dataMax / 50) * 50)]}
                  tick={{fontSize: 11, fill: '#78716C'}}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={126}
                  tick={{fontSize: 11, fill: '#78716C'}}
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
                  formatter={(
                    val: unknown,
                    _name: unknown,
                    item: {payload?: {pm25?: number; category?: string}},
                  ) => [
                    `${val} AQI (${item?.payload?.category ?? ''}) · ${item?.payload?.pm25 ?? '—'} µg/m³ PM2.5`,
                    'Live Reading',
                  ]}
                />
                <ReferenceLine x={100} stroke="#98CB4F" strokeDasharray="4 4" />
                <ReferenceLine x={200} stroke="#FF9933" strokeDasharray="4 4" />
                <Bar dataKey="aqi" radius={[0, 2, 2, 0]} maxBarSize={20}>
                  {chartData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} fillOpacity={0.88} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}
