import 'leaflet/dist/leaflet.css';
import {useQuery} from '@tanstack/react-query';
import {
  AlertTriangle,
  Compass,
  Factory,
  Layers,
  Loader2,
  LocateFixed,
  Pause,
  Play,
  Wind,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import {
  Circle,
  CircleMarker,
  MapContainer,
  Polygon,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
} from 'recharts';
import {
  apiClient,
  type IndustrialCorridorPlume,
  type StationScope,
  type StationSummary,
} from '../api/client';
import {AqiBadge} from '../components/AqiBadge';
import {WindDispersionOverlay} from '../components/WindDispersionOverlay';
import {useGeolocation} from '../hooks/useGeolocation';
import {formatIstDateTime} from '../lib/aqi';

interface MapPageProps {
  onSelectLocalityForDashboard: (localityName: string) => void;
}

const SCOPE_VIEWPORTS: Record<StationScope, {lat: number; lon: number; zoom: number; label: string}> =
  {
    hyderabad: {lat: 17.44, lon: 78.42, zoom: 11, label: 'Hyderabad (8)'},
    india: {lat: 21.8, lon: 78.9, zoom: 5, label: 'India Metros (10)'},
    global: {lat: 22.0, lon: 20.0, zoom: 2, label: 'Global Cities (8)'},
    all: {lat: 21.0, lon: 55.0, zoom: 3, label: 'All (26)'},
  };

function stationDisplayLocality(st: StationSummary): string {
  return st.name.replace(/\s*\(Open-Meteo Proxy\)\s*/i, '').trim();
}

function MapFocusController({target}: {target: {lat: number; lon: number; zoom?: number} | null}) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    map.flyTo([target.lat, target.lon], target.zoom ?? 12, {duration: 0.65});
  }, [map, target]);
  return null;
}

export function MapPage({onSelectLocalityForDashboard}: MapPageProps) {
  const [scope, setScope] = useState<StationScope>('hyderabad');
  const {coords, isLocating, error: geoError, requestGps} = useGeolocation();

  const stationsQuery = useQuery({
    queryKey: ['stations', scope, coords?.lat ?? null, coords?.lon ?? null],
    queryFn: () =>
      apiClient.getStations({
        scope,
        lat: coords?.lat,
        lon: coords?.lon,
      }),
  });
  const dispersionQuery = useQuery({
    queryKey: ['dispersion'],
    queryFn: () => apiClient.getDispersion(),
  });

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedCorridorId, setSelectedCorridorId] = useState<string | null>(null);
  const [focusTarget, setFocusTarget] = useState<{lat: number; lon: number; zoom?: number} | null>(
    null,
  );
  const [showVectors, setShowVectors] = useState<boolean>(true);
  const [showPlumes, setShowPlumes] = useState<boolean>(true);
  const [showInversion, setShowInversion] = useState<boolean>(true);
  const [animateFlow, setAnimateFlow] = useState<boolean>(true);

  const stations = stationsQuery.data?.stations ?? [];
  const selected = stations.find((s) => s.id === selectedId) ?? stations[0];
  const dispersion = dispersionQuery.data;
  const selectedVector = dispersion?.stations.find((v) => v.station_id === selected?.id);
  const showHyderabadOverlays = scope === 'hyderabad' || scope === 'all';

  const highRiskCorridors: IndustrialCorridorPlume[] = (dispersion?.corridors ?? []).filter(
    (c) => (c.inversion_risk ?? dispersion?.city_summary.inversion_risk) === 'High',
  );

  const handleScopeChange = (nextScope: StationScope) => {
    setScope(nextScope);
    setSelectedId(null);
    setSelectedCorridorId(null);
    const vp = SCOPE_VIEWPORTS[nextScope];
    setFocusTarget({lat: vp.lat, lon: vp.lon, zoom: vp.zoom});
  };

  const handleLocateMe = async () => {
    const pos = await requestGps();
    if (!pos) return;
    setSelectedId(`gps:${pos.lat.toFixed(4)},${pos.lon.toFixed(4)}`);
    setSelectedCorridorId(null);
    setFocusTarget({lat: pos.lat, lon: pos.lon, zoom: 12});
  };

  const handleFocusCorridor = (corridor: IndustrialCorridorPlume) => {
    setSelectedCorridorId(corridor.id);
    setShowInversion(true);
    setShowPlumes(true);
    setFocusTarget({lat: corridor.lat, lon: corridor.lon, zoom: 12});
  };

  const handleOpenDashboardForStation = (st: StationSummary) => {
    const label = stationDisplayLocality(st);
    if (st.id.startsWith('gps:')) {
      const cleanLabel = label.replace(/\s*\(Your GPS\)\s*$/i, '').replace(/^Your GPS\s*·\s*/i, '');
      onSelectLocalityForDashboard(`gps:${st.lat.toFixed(4)},${st.lon.toFixed(4)}|${cleanLabel}`);
      return;
    }
    if (scope === 'hyderabad') {
      onSelectLocalityForDashboard(label);
      return;
    }
    onSelectLocalityForDashboard(`gps:${st.lat.toFixed(4)},${st.lon.toFixed(4)}|${label}`);
  };

  const gpsStation = stations.find((s) => s.id.startsWith('gps:'));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100">
            Live Air Quality Map &amp; Dispersion Overlay
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Live GPS beacon, Hyderabad/India/Global stations, animated wind vectors, and high-risk
            industrial thermal inversion zones
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleLocateMe()}
            disabled={isLocating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-semibold bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isLocating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{isLocating ? 'Locating…' : coords ? 'Center on My GPS' : 'My GPS'}</span>
          </button>

          {showHyderabadOverlays && (
            <>
              <button
                type="button"
                onClick={() => setShowVectors((v) => !v)}
                aria-pressed={showVectors}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showVectors
                    ? 'border-[#1E3A8A] dark:border-blue-500 bg-[#1E3A8A]/10 dark:bg-blue-950/50 text-[#1E3A8A] dark:text-blue-300'
                    : 'border-stone-300 dark:border-neutral-700 text-stone-600 dark:text-stone-300'
                }`}
              >
                <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Wind Vectors</span>
              </button>

              <button
                type="button"
                onClick={() => setShowInversion((v) => !v)}
                aria-pressed={showInversion}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showInversion
                    ? 'border-rose-700 dark:border-rose-500 bg-rose-500/10 text-rose-800 dark:text-rose-300'
                    : 'border-stone-300 dark:border-neutral-700 text-stone-600 dark:text-stone-300'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Inversion Zones</span>
              </button>

              <button
                type="button"
                onClick={() => setShowPlumes((v) => !v)}
                aria-pressed={showPlumes}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  showPlumes
                    ? 'border-amber-700 dark:border-amber-500 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                    : 'border-stone-300 dark:border-neutral-700 text-stone-600 dark:text-stone-300'
                }`}
              >
                <Factory className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Industrial Plumes</span>
              </button>

              <button
                type="button"
                onClick={() => setAnimateFlow((v) => !v)}
                aria-pressed={animateFlow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
              >
                {animateFlow ? (
                  <>
                    <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pause Flow</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Play Flow</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Map Scope Selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Map region scope"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413]"
        >
          {(Object.keys(SCOPE_VIEWPORTS) as StationScope[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={scope === key}
              onClick={() => handleScopeChange(key)}
              className={`px-3 py-1 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                scope === key
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              {SCOPE_VIEWPORTS[key].label}
            </button>
          ))}
        </div>

        {geoError && (
          <span className="text-xs text-amber-800 dark:text-amber-300">{geoError}</span>
        )}
      </div>

      {/* High-Risk Thermal Inversion Alert Strip when industrial trapping is active */}
      {showHyderabadOverlays && dispersion && highRiskCorridors.length > 0 && (
        <div
          role="status"
          className="rounded-sm border border-rose-300 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/25 px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-xs">
            <AlertTriangle
              className="h-4 w-4 text-rose-700 dark:text-rose-400 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="space-y-0.5">
              <div className="font-semibold text-rose-900 dark:text-rose-200">
                High-Risk Thermal Inversion Active Near {highRiskCorridors.length} Industrial{' '}
                {highRiskCorridors.length === 1 ? 'Corridor' : 'Corridors'}
              </div>
              <p className="text-rose-800/90 dark:text-rose-300/90">
                Shallow boundary layer ({dispersion.city_summary.mean_boundary_layer_m} m mean BLH)
                and light {dispersion.city_summary.dominant_wind_from_cardinal} drift (
                {dispersion.city_summary.mean_wind_speed_kmh} km/h) are trapping emissions near{' '}
                {highRiskCorridors.map((c) => c.name).join(', ')}.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {highRiskCorridors.map((corridor) => (
              <button
                key={corridor.id}
                type="button"
                onClick={() => handleFocusCorridor(corridor)}
                className="px-2.5 py-1 rounded-sm border border-rose-300 dark:border-rose-800 bg-white dark:bg-[#141413] text-[11px] font-medium text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-950/50 transition-colors whitespace-nowrap"
              >
                Inspect {corridor.name.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>
      )}

      {stationsQuery.isLoading && (
        <div className="h-[520px] rounded-sm border border-stone-200 dark:border-neutral-800 bg-stone-100 dark:bg-neutral-800 animate-pulse" />
      )}

      {stationsQuery.error && (
        <div className="rounded-sm border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
          Failed to load stations: {stationsQuery.error.message}
        </div>
      )}

      {!stationsQuery.isLoading && !stationsQuery.error && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-8 relative rounded-sm border border-stone-200 dark:border-neutral-800 overflow-hidden h-[520px]">
            <MapContainer
              center={[17.44, 78.42]}
              zoom={11}
              scrollWheelZoom
              className="h-full w-full"
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />

              <MapFocusController target={focusTarget} />

              {/* High-DPI Animated Wind Streamlines, Directional Chevrons & Thermal Inversion Contours */}
              {showHyderabadOverlays && (
                <WindDispersionOverlay
                  dispersion={dispersion}
                  showVectors={showVectors}
                  showInversion={showInversion}
                  animated={animateFlow}
                  selectedCorridorId={selectedCorridorId}
                />
              )}

              {/* Industrial Corridor Downwind Plumes */}
              {showHyderabadOverlays &&
                showPlumes &&
                dispersion?.corridors.map((corridor) => (
                  <Polygon
                    key={corridor.id}
                    positions={corridor.plume_polygon}
                    pathOptions={{
                      color: '#B45309',
                      weight: selectedCorridorId === corridor.id ? 2 : 1.3,
                      dashArray: '5 4',
                      fillColor: '#F59E0B',
                      fillOpacity: 0.16,
                    }}
                    eventHandlers={{
                      click: () => setSelectedCorridorId(corridor.id),
                    }}
                  >
                    <Tooltip sticky>
                      <div className="text-xs space-y-0.5">
                        <div className="font-semibold">{corridor.name} — Downwind Plume</div>
                        <div className="text-stone-600">{corridor.type}</div>
                        <div>
                          Downwind zones:{' '}
                          <strong>
                            {corridor.downwind_stations.length > 0
                              ? corridor.downwind_stations.join(', ')
                              : 'Outer perimeter'}
                          </strong>
                        </div>
                      </div>
                    </Tooltip>
                  </Polygon>
                ))}

              {/* Interactive Hit-Zones for Corridor Thermal Inversion Caps */}
              {showHyderabadOverlays &&
                showInversion &&
                dispersion?.corridors.map((corridor) => {
                  const risk = corridor.inversion_risk ?? dispersion.city_summary.inversion_risk;
                  const blh =
                    corridor.boundary_layer_m ?? dispersion.city_summary.mean_boundary_layer_m;
                  const radiusMeters =
                    (corridor.trapping_radius_km ??
                      (risk === 'High' ? 5.8 : risk === 'Moderate' ? 4.2 : 2.8)) * 1000;
                  return (
                    <Circle
                      key={`${corridor.id}-inversion-hit`}
                      center={[corridor.lat, corridor.lon]}
                      radius={radiusMeters}
                      pathOptions={{
                        color: 'transparent',
                        weight: 0,
                        fillColor: 'transparent',
                        fillOpacity: 0,
                      }}
                      eventHandlers={{
                        click: () => setSelectedCorridorId(corridor.id),
                      }}
                    >
                      <Tooltip sticky>
                        <div className="text-xs space-y-0.5 max-w-[240px]">
                          <div className="font-semibold">
                            {corridor.name} ({risk} Inversion Risk)
                          </div>
                          <div>
                            Mixing height: <strong>{blh} m</strong> · Wind:{' '}
                            <strong>
                              {corridor.wind_speed_kmh ??
                                dispersion.city_summary.mean_wind_speed_kmh}{' '}
                              km/h {corridor.wind_from_cardinal ?? ''}
                            </strong>
                          </div>
                          {corridor.trapping_note && (
                            <div className="text-stone-600 whitespace-normal">
                              {corridor.trapping_note}
                            </div>
                          )}
                        </div>
                      </Tooltip>
                      <Popup>
                        <div className="text-xs space-y-1 max-w-[240px]">
                          <div className="font-semibold">{corridor.name}</div>
                          <div>
                            Inversion Risk: <strong>{risk}</strong> (BLH {blh} m)
                          </div>
                          <div>
                            Trapping Radius:{' '}
                            <strong>{corridor.trapping_radius_km ?? 4.5} km</strong>
                          </div>
                          {corridor.downwind_stations.length > 0 && (
                            <div>Downwind: {corridor.downwind_stations.join(', ')}</div>
                          )}
                          {corridor.trapping_note && (
                            <div className="text-stone-600 pt-0.5">{corridor.trapping_note}</div>
                          )}
                        </div>
                      </Popup>
                    </Circle>
                  );
                })}

              {/* Industrial Corridor Source Markers */}
              {showHyderabadOverlays &&
                (showPlumes || showInversion) &&
                dispersion?.corridors.map((corridor) => {
                  const risk = corridor.inversion_risk ?? dispersion.city_summary.inversion_risk;
                  return (
                    <CircleMarker
                      key={`${corridor.id}-src`}
                      center={[corridor.lat, corridor.lon]}
                      radius={6.5}
                      pathOptions={{
                        color: '#FAF9F6',
                        weight: 2,
                        fillColor: risk === 'High' ? '#B91C1C' : '#D97706',
                        fillOpacity: 1,
                      }}
                      eventHandlers={{
                        click: () => setSelectedCorridorId(corridor.id),
                      }}
                    >
                      <Tooltip direction="top" offset={[0, -6]}>
                        <span className="text-xs font-semibold">
                          {corridor.name} · {risk} Inversion
                        </span>
                      </Tooltip>
                    </CircleMarker>
                  );
                })}

              {/* Live GPS Accuracy Halo */}
              {coords && (
                <Circle
                  center={[coords.lat, coords.lon]}
                  radius={Math.max(250, Math.min(2500, coords.accuracyM))}
                  pathOptions={{
                    color: '#1E3A8A',
                    weight: 1.5,
                    dashArray: '4 4',
                    fillColor: '#2563EB',
                    fillOpacity: 0.14,
                  }}
                />
              )}

              {/* Station AQI Markers (including pinned GPS Beacon) */}
              {stations.map((st) => {
                const isGps = st.id.startsWith('gps:');
                const color = isGps ? '#1E3A8A' : (st.latest_color ?? '#78716C');
                const locLabel = stationDisplayLocality(st);
                const vec = dispersion?.stations.find((v) => v.station_id === st.id);
                return (
                  <CircleMarker
                    key={st.id}
                    center={[st.lat, st.lon]}
                    radius={isGps ? 12 : selected?.id === st.id ? 13 : 10}
                    pathOptions={{
                      color: isGps ? '#FAF9F6' : '#1C1917',
                      weight: isGps ? 3 : selected?.id === st.id ? 2.5 : 1.5,
                      fillColor: color,
                      fillOpacity: 0.92,
                    }}
                    eventHandlers={{
                      click: () => {
                        setSelectedId(st.id);
                        setSelectedCorridorId(null);
                      },
                    }}
                  >
                    <Tooltip direction="top" offset={[0, -8]}>
                      <div className="text-xs font-medium">
                        {locLabel}: {st.latest_aqi ?? '—'} AQI ({st.latest_category ?? 'No data'})
                        {vec
                          ? ` · ${vec.wind_speed_kmh} km/h from ${vec.wind_from_cardinal} → ${vec.blow_to_cardinal}`
                          : st.wind_speed_kmh !== null && st.wind_speed_kmh !== undefined
                            ? ` · ${st.wind_speed_kmh} km/h ${st.wind_from_cardinal ?? ''}`
                            : ''}
                      </div>
                    </Tooltip>
                    <Popup>
                      <div className="text-xs space-y-1">
                        <div className="font-semibold">{locLabel}</div>
                        <div>
                          AQI: <strong>{st.latest_aqi ?? '—'}</strong> (
                          {st.latest_category ?? 'N/A'})
                        </div>
                        <div>PM2.5: {st.latest_pm25 ?? '—'} µg/m³</div>
                        {vec && (
                          <div>
                            Wind: {vec.wind_speed_kmh} km/h from {vec.wind_from_cardinal} →{' '}
                            {vec.blow_to_cardinal} · BLH {vec.boundary_layer_m}m
                          </div>
                        )}
                      </div>
                    </Popup>
                  </CircleMarker>
                );
              })}
            </MapContainer>

            {/* Floating Editorial Overlay Legend */}
            <div
              aria-label="Map overlay legend"
              className="pointer-events-auto absolute bottom-3 left-3 z-[500] rounded-sm border border-stone-200 dark:border-neutral-800 bg-white/95 dark:bg-[#141413]/95 backdrop-blur-sm px-3 py-2.5 text-[11px] text-stone-700 dark:text-stone-200 space-y-1.5 shadow-sm max-w-[270px]"
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Map Telemetry Key
              </div>
              {gpsStation && (
                <div className="flex items-center gap-2">
                  <span className="inline-block w-3 h-3 rounded-full border-2 border-white bg-[#1E3A8A] shrink-0" />
                  <span>Your Live GPS Beacon ({gpsStation.latest_aqi ?? '—'} AQI)</span>
                </div>
              )}
              {showHyderabadOverlays && (
                <>
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-5 h-0.5 bg-[#1E3A8A] dark:bg-blue-400 shrink-0" />
                    <span>
                      Animated wind vectors (
                      {dispersion
                        ? `${dispersion.city_summary.mean_wind_speed_kmh} km/h ${dispersion.city_summary.dominant_wind_from_cardinal}→${dispersion.city_summary.dominant_blow_to_cardinal}`
                        : 'Live'}
                      )
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-3.5 h-3.5 rounded-full border border-dashed border-rose-700 bg-rose-600/25 shrink-0" />
                    <span>High-risk industrial inversion zone (BLH &lt; 350m)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-3.5 h-3.5 rounded-sm border border-dashed border-amber-700 bg-amber-500/20 shrink-0" />
                    <span>Downwind industrial dispersion plume</span>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="lg:col-span-4 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 flex flex-col justify-between gap-4">
            {selected ? (
              <div className="space-y-4">
                <div>
                  <div className="text-xs uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    {selected.id.startsWith('gps:') ? 'Live GPS Location' : 'Selected Station'}
                  </div>
                  <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100 mt-0.5">
                    {stationDisplayLocality(selected)}
                  </h2>
                  <div className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums mt-0.5">
                    {selected.lat.toFixed(4)}, {selected.lon.toFixed(4)} · {selected.source}
                  </div>
                </div>

                {selected.latest_aqi !== null ? (
                  <div className="space-y-3 py-3 border-y border-stone-200 dark:border-neutral-800">
                    <div className="flex items-center gap-3">
                      <span className="font-mono tabular-nums text-4xl font-semibold text-stone-950 dark:text-stone-50">
                        {selected.latest_aqi}
                      </span>
                      <AqiBadge aqi={selected.latest_aqi} />
                    </div>
                    <div className="text-xs text-stone-600 dark:text-stone-300 font-mono tabular-nums">
                      PM2.5: {selected.latest_pm25?.toFixed(1) ?? '—'} µg/m³
                    </div>
                    {(selectedVector || selected.wind_speed_kmh !== null) && (
                      <div className="grid grid-cols-2 gap-2 pt-1 text-[11px] font-mono tabular-nums text-stone-600 dark:text-stone-300">
                        <div>
                          Wind:{' '}
                          {selectedVector
                            ? `${selectedVector.wind_speed_kmh} km/h (${selectedVector.wind_from_cardinal}→${selectedVector.blow_to_cardinal})`
                            : `${selected.wind_speed_kmh ?? '—'} km/h ${selected.wind_from_cardinal ?? ''}`}
                        </div>
                        <div>
                          BLH:{' '}
                          {selectedVector?.boundary_layer_m ?? selected.boundary_layer_m ?? '—'} m
                        </div>
                        <div>
                          Inversion:{' '}
                          {selectedVector?.inversion_risk ?? selected.inversion_risk ?? 'Low'}
                        </div>
                        <div>
                          Temp:{' '}
                          {(selectedVector?.temp_c ?? selected.temp_c) !== null &&
                          (selectedVector?.temp_c ?? selected.temp_c) !== undefined
                            ? `${selectedVector?.temp_c ?? selected.temp_c}°C`
                            : '—'}
                        </div>
                      </div>
                    )}
                    {selected.as_of && (
                      <div className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                        Updated {formatIstDateTime(selected.as_of)}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-sm text-stone-500 py-4">No recent readings recorded.</div>
                )}

                <button
                  type="button"
                  onClick={() => handleOpenDashboardForStation(selected)}
                  className="w-full py-2.5 px-4 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                >
                  Open 48h Forecast on Dashboard
                </button>
              </div>
            ) : (
              <div className="text-sm text-stone-500">Select a station marker to inspect details.</div>
            )}

            <div className="space-y-1.5 border-t border-stone-200 dark:border-neutral-800 pt-3">
              <div className="text-xs font-medium text-stone-700 dark:text-stone-300">
                Locations in Scope ({stations.length})
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-stone-100 dark:divide-neutral-800">
                {stations.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(s.id);
                      setSelectedCorridorId(null);
                      setFocusTarget({lat: s.lat, lon: s.lon, zoom: scope === 'hyderabad' ? 12 : 10});
                    }}
                    className={`w-full py-2 px-2 flex items-center justify-between text-xs text-left rounded-sm hover:bg-stone-50 dark:hover:bg-neutral-800 ${
                      selected?.id === s.id ? 'bg-stone-100 dark:bg-neutral-800 font-semibold' : ''
                    }`}
                  >
                    <span className="truncate flex items-center gap-1.5">
                      {s.id.startsWith('gps:') && (
                        <LocateFixed
                          className="h-3 w-3 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate">{stationDisplayLocality(s)}</span>
                    </span>
                    <span className="font-mono tabular-nums shrink-0">
                      {s.latest_aqi ?? '—'} AQI
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WIND ROSE & INDUSTRIAL THERMAL INVERSION ANALYTICS PANEL */}
      {dispersion && (
        <section
          aria-label="Hyderabad Wind Rose and Dispersion Analysis"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6"
        >
          <div className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Compass className="h-4 w-4 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                <h2 className="font-display text-base font-medium text-stone-950 dark:text-stone-100">
                  24-Hour Wind Rose (Origin Frequency %)
                </h2>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-stone-500">
                Dominant: {dispersion.city_summary.dominant_wind_from_cardinal} →{' '}
                {dispersion.city_summary.dominant_blow_to_cardinal}
              </span>
            </div>

            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={dispersion.wind_rose} outerRadius="72%">
                  <PolarGrid stroke="#D6D3D1" strokeOpacity={0.5} />
                  <PolarAngleAxis
                    dataKey="direction"
                    tick={{fontSize: 11, fill: '#78716C', fontFamily: 'IBM Plex Mono'}}
                  />
                  <PolarRadiusAxis
                    angle={90}
                    tick={{fontSize: 10, fill: '#78716C'}}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: '#141413',
                      border: '1px solid #262626',
                      borderRadius: '2px',
                      fontSize: '12px',
                      color: '#F5F5F4',
                    }}
                    formatter={(val: unknown, name: unknown) => [
                      name === 'frequency_pct' ? `${val}% of hours` : `${val} km/h`,
                      name === 'frequency_pct' ? 'Directional Share' : 'Avg Wind Speed',
                    ]}
                  />
                  <Radar
                    name="frequency_pct"
                    dataKey="frequency_pct"
                    stroke="#1E3A8A"
                    fill="#1E3A8A"
                    fillOpacity={0.32}
                    strokeWidth={2}
                  />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-7 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-4">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
                Atmospheric Dispersion &amp; Thermal Inversion Watch
              </div>
              <h2 className="font-display text-base font-medium text-stone-950 dark:text-stone-100 mt-0.5">
                Industrial Corridor Trapping &amp; Downwind Drift
              </h2>
              <p className="text-xs text-stone-600 dark:text-stone-300 mt-1.5 leading-relaxed">
                {dispersion.city_summary.explanation}
              </p>
            </div>

            <dl className="grid grid-cols-3 border-y border-stone-200 dark:border-neutral-800 divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
              <div className="px-3 py-2.5">
                <dt className="text-[10px] font-mono uppercase text-stone-500">Mean Wind</dt>
                <dd className="font-mono tabular-nums text-base font-semibold text-stone-950 dark:text-stone-50">
                  {dispersion.city_summary.mean_wind_speed_kmh} km/h
                </dd>
              </div>
              <div className="px-3 py-2.5">
                <dt className="text-[10px] font-mono uppercase text-stone-500">Mixing Height</dt>
                <dd className="font-mono tabular-nums text-base font-semibold text-stone-950 dark:text-stone-50">
                  {dispersion.city_summary.mean_boundary_layer_m} m
                </dd>
              </div>
              <div className="px-3 py-2.5">
                <dt className="text-[10px] font-mono uppercase text-stone-500">Inversion Risk</dt>
                <dd
                  className={`font-mono text-base font-semibold ${
                    dispersion.city_summary.inversion_risk === 'High'
                      ? 'text-rose-600 dark:text-rose-400'
                      : dispersion.city_summary.inversion_risk === 'Moderate'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {dispersion.city_summary.inversion_risk}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Industrial Corridor Inversion Zones (Click to Focus on Map)
              </div>
              <div className="divide-y divide-stone-100 dark:divide-neutral-800 border-t border-stone-200 dark:border-neutral-800">
                {dispersion.corridors.map((corridor) => {
                  const risk = corridor.inversion_risk ?? dispersion.city_summary.inversion_risk;
                  const blh =
                    corridor.boundary_layer_m ?? dispersion.city_summary.mean_boundary_layer_m;
                  const isFocused = selectedCorridorId === corridor.id;
                  return (
                    <button
                      key={corridor.id}
                      type="button"
                      onClick={() => {
                        if (scope !== 'hyderabad' && scope !== 'all') {
                          setScope('hyderabad');
                        }
                        handleFocusCorridor(corridor);
                      }}
                      className={`w-full text-left py-2.5 px-2 rounded-sm transition-colors hover:bg-stone-50 dark:hover:bg-neutral-800/60 space-y-1 ${
                        isFocused ? 'bg-stone-100/80 dark:bg-neutral-800/80' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-semibold text-stone-950 dark:text-stone-100">
                            {corridor.name}
                          </span>{' '}
                          <span className="text-stone-500 dark:text-stone-400">
                            · {corridor.type}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 font-mono tabular-nums text-[11px]">
                          <span
                            className={
                              risk === 'High'
                                ? 'font-semibold text-rose-700 dark:text-rose-400'
                                : risk === 'Moderate'
                                  ? 'font-semibold text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            {risk} Inversion
                          </span>
                          <span className="text-stone-400" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-stone-600 dark:text-stone-300">
                            {blh} m BLH · {corridor.trapping_radius_km ?? 4.5} km cap
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-600 dark:text-stone-400">
                        <span className="truncate max-w-md">
                          {corridor.trapping_note ?? 'Live boundary-layer monitoring active.'}
                        </span>
                        <span className="font-mono shrink-0 text-stone-700 dark:text-stone-300">
                          {corridor.downwind_stations.length > 0
                            ? `Downwind: ${corridor.downwind_stations.join(', ')}`
                            : 'Outer perimeter drift'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
