import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosResponse,
  type AxiosResponseHeaders,
  type RawAxiosResponseHeaders,
} from 'axios';
import type {ActivityId, HealthProfileId} from '../styles/tokens';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) || '/api';

export interface TrendPoint {
  ts_utc: string;
  pm25: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  aqi: number | null;
}

export interface AQIResponse {
  locality: string;
  station_id: string;
  station_name: string;
  lat: number;
  lon: number;
  aqi: number;
  category: string;
  color: string;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  as_of: string;
  source: string;
  stale: boolean;
  trend_24h: TrendPoint[];
}

export interface ForecastPoint {
  target_ts: string;
  pm25_pred: number;
  pm25_p10?: number;
  pm25_p90?: number;
  aqi: number;
  aqi_p10?: number;
  aqi_p90?: number;
  o3_pred?: number | null;
  wind_speed_kmh?: number | null;
  wind_dir_deg?: number | null;
  boundary_layer_m?: number | null;
  confidence_label?: 'High' | 'Moderate' | 'Volatile';
  inversion_risk?: 'Low' | 'Moderate' | 'High';
  category: string;
  color: string;
}

export interface ForecastResponse {
  locality: string;
  station_id: string;
  station_name: string;
  lat: number;
  lon: number;
  hours: number;
  as_of: string;
  source: string;
  stale: boolean;
  model_version: string;
  points: ForecastPoint[];
}

export interface HistoryHourlyPoint {
  ts_utc: string;
  pm25: number;
  aqi: number;
  category: string;
  color: string;
}

export interface HistoryDailyPoint {
  date_ist: string;
  label: string;
  mean_aqi: number;
  min_aqi: number;
  max_aqi: number;
  mean_pm25: number;
  category: string;
  color: string;
  sample_count: number;
}

export interface HistoryStreaks {
  good_or_satisfactory_days: number;
  moderate_days: number;
  poor_plus_days: number;
  longest_clean_streak: number;
  current_clean_streak: number;
}

export interface DiurnalComparisonPoint {
  hour_ist: number;
  label: string;
  weekday_aqi: number | null;
  weekend_aqi: number | null;
  delta: number | null;
}

export interface HistorySummary {
  mean_aqi: number | null;
  min_aqi: number | null;
  max_aqi: number | null;
  cleanest_day_label: string | null;
  cleanest_day_aqi: number | null;
  peak_day_label: string | null;
  peak_day_aqi: number | null;
}

export interface HistoryResponse {
  locality: string;
  station_id: string;
  station_name: string;
  days: number;
  as_of: string;
  source: string;
  stale: boolean;
  hourly: HistoryHourlyPoint[];
  daily: HistoryDailyPoint[];
  streaks?: HistoryStreaks;
  diurnal_comparison?: DiurnalComparisonPoint[];
  summary: HistorySummary;
}

export interface DispersionStationVector {
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  vector_end_lat: number;
  vector_end_lon: number;
  wind_speed_kmh: number;
  wind_from_deg: number;
  wind_from_cardinal: string;
  blow_to_deg: number;
  blow_to_cardinal: string;
  boundary_layer_m: number;
  temp_c: number | null;
  rh_pct: number | null;
  inversion_risk: 'Low' | 'Moderate' | 'High';
  aqi: number | null;
}

export interface WindRoseSector {
  direction: string;
  frequency_pct: number;
  avg_speed_kmh: number;
}

export interface IndustrialCorridorPlume {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  plume_polygon: [number, number][];
  downwind_stations: string[];
  boundary_layer_m?: number;
  wind_speed_kmh?: number;
  wind_from_cardinal?: string;
  blow_to_deg?: number;
  inversion_risk?: 'Low' | 'Moderate' | 'High';
  trapping_radius_km?: number;
  trapping_note?: string;
}

export interface DispersionResponse {
  as_of: string;
  city_summary: {
    mean_wind_speed_kmh: number;
    dominant_wind_from_deg: number;
    dominant_wind_from_cardinal: string;
    dominant_blow_to_cardinal: string;
    mean_boundary_layer_m: number;
    inversion_risk: 'Low' | 'Moderate' | 'High';
    explanation: string;
  };
  wind_rose: WindRoseSector[];
  stations: DispersionStationVector[];
  corridors: IndustrialCorridorPlume[];
}

export interface BestTimeWindow {
  start_ts: string;
  end_ts: string;
  start_ist: string;
  end_ist: string;
  duration_minutes: number;
  mean_aqi: number;
  mean_pm25: number;
  category: string;
  color: string;
  verdict: string;
}

export interface BestTimeResponse {
  locality: string;
  activity: ActivityId;
  daylight_only: boolean;
  as_of: string;
  source: string;
  stale: boolean;
  windows: BestTimeWindow[];
}

export interface StationSummary {
  id: string;
  name: string;
  lat: number;
  lon: number;
  source: string;
  latest_aqi: number | null;
  latest_category: string | null;
  latest_color: string | null;
  latest_pm25: number | null;
  latest_pm10?: number | null;
  latest_no2?: number | null;
  latest_o3?: number | null;
  dominant_pollutant?: string | null;
  aqi_delta_3h?: number | null;
  min_24h_aqi?: number | null;
  max_24h_aqi?: number | null;
  sparkline_12h?: number[];
  wind_speed_kmh?: number | null;
  wind_from_cardinal?: string | null;
  boundary_layer_m?: number | null;
  temp_c?: number | null;
  rh_pct?: number | null;
  inversion_risk?: 'Low' | 'Moderate' | 'High' | null;
  as_of: string | null;
  stale: boolean;
}

export interface CityReportSummary {
  city_mean_aqi: number | null;
  active_count: number;
  total_count: number;
  cleanest_locality: string | null;
  cleanest_aqi: number | null;
  worst_locality: string | null;
  worst_aqi: number | null;
  good_or_satisfactory_count: number;
  moderate_count: number;
  poor_plus_count: number;
}

export interface LocationSearchItem {
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lon: number;
  displayName: string;
  regionTag: string;
}

export interface GpsReverseResponse {
  label: string;
  location_token: string;
  lat: number;
  lon: number;
  aqi: number;
  category: string;
  color: string;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  wind_speed_kmh: number | null;
  wind_from_cardinal: string | null;
  boundary_layer_m: number | null;
  temp_c: number | null;
  inversion_risk: 'Low' | 'Moderate' | 'High';
  as_of: string;
}

export type StationScope = 'hyderabad' | 'india' | 'global' | 'all';

export interface StationsResponse {
  stations: StationSummary[];
  city_report?: CityReportSummary;
  as_of: string;
  source: string;
}

export interface AdviceResponse {
  profile: HealthProfileId;
  aqi: number;
  category: string;
  color: string;
  verdict: string;
  summary: string;
  actions: string[];
  disclaimer: string;
  sources: string[];
  as_of: string;
}

export interface SubscriptionItem {
  id: number;
  chat_id: string;
  locality: string;
  threshold: number;
  last_alert_at: string | null;
  active: boolean;
  created_at: string;
}

export interface SubscriptionsListResponse {
  subscriptions: SubscriptionItem[];
  as_of: string;
}

export interface ModelHorizonMetrics {
  rmse: number;
  mae: number;
  r2: number;
  gain_vs_persistence_pct: number;
  cpcb_category_accuracy: number;
  spike_day_rmse: number | null;
  spike_day_mae: number | null;
  spike_day_count: number;
  n_samples: number;
}

export interface ShapDriver {
  feature: string;
  mean_abs_shap: number;
}

export interface InsightsResponse {
  metrics: {
    model_version: string;
    trained_at_utc: string;
    horizons: number[];
    feature_count: number;
    station_count: number;
    dataset_rows: number;
    split: string;
    winners_by_horizon: Record<string, string>;
    metrics_by_horizon: Record<string, Record<string, ModelHorizonMetrics>>;
    shap_top_drivers: ShapDriver[];
    shap_interpretation: string;
    plots: string[];
  };
  agent_eval: {
    model: string;
    total_questions: number;
    tool_selection_accuracy: number;
    parameter_accuracy: number;
    cases: Array<{
      id: string;
      question: string;
      expected_tools: string[];
      called_tools: string[];
      tool_match: boolean;
      param_matched: number;
      param_total: number;
      reply_preview: string;
    }>;
  } | null;
  as_of: string;
}

export interface AiTelemetrySnippet {
  locality: string;
  aqi: number;
  category: string;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  as_of: string;
}

export interface AiVisionAnalysis {
  scene_type: string;
  visual_haze_level: string;
  estimated_visibility_km: number;
  confidence: 'High' | 'Medium' | 'Low' | string;
  detected_cues: string[];
  telemetry_comparison: string;
  summary: string;
  recommended_actions: string[];
}

export interface AiVisionResponse {
  analysis: AiVisionAnalysis;
  telemetry: AiTelemetrySnippet | null;
  location: string;
  model: string;
  as_of: string;
}

export interface AiNewsSource {
  title: string;
  uri: string;
}

export type AiNewsFocus = 'general' | 'advisories' | 'smoke_fire' | 'traffic_dust';

export interface AiNewsRadarResponse {
  location: string;
  focus: AiNewsFocus;
  report_markdown: string;
  sources: AiNewsSource[];
  telemetry: AiTelemetrySnippet | null;
  model: string;
  as_of: string;
}

export interface AiDailyBriefing {
  headline: string;
  risk_verdict: string;
  executive_summary: string;
  time_blocks: Array<{
    period: string;
    outlook: string;
    guidance: string;
  }>;
  indoor_and_gear: string[];
  audio_script: string;
}

export interface AiDailyBriefingResponse {
  briefing: AiDailyBriefing;
  telemetry: AiTelemetrySnippet | null;
  top_window: {
    start_ist: string;
    end_ist: string;
    mean_aqi: number;
    mean_pm25: number;
    category: string;
  } | null;
  location: string;
  profile: string;
  model: string;
  as_of: string;
}

export type GeminiTtsVoice = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface AiAudioResponse {
  audioBase64: string;
  mimeType: string;
  voice: GeminiTtsVoice;
  model: string;
  as_of: string;
}

export interface AiTranscribeResponse {
  transcript: string;
  model: string;
  as_of: string;
}

export interface PredictiveObservedPoint {
  ts_utc: string;
  label_ist: string;
  aqi: number;
  pm25: number;
  diurnal_baseline_aqi: number | null;
  category: string;
  color: string;
}

export interface PredictiveForecastPoint {
  hour_offset: number;
  target_ts: string;
  label_ist: string;
  predicted_aqi: number;
  lower_aqi: number;
  upper_aqi: number;
  predicted_pm25: number;
  lower_pm25: number;
  upper_pm25: number;
  diurnal_baseline_aqi: number | null;
  wind_speed_kmh: number | null;
  inversion_risk: string;
  regime: string;
  category: string;
  color: string;
}

export interface PredictiveDriver {
  factor: string;
  impact: string;
  detail: string;
}

export interface PredictiveAnalysis {
  headline: string;
  trend_direction: string;
  confidence_level: string;
  pattern_analysis: string;
  peak_window: {
    hour_label: string;
    expected_aqi: number;
    reason: string;
  };
  cleanest_window: {
    hour_label: string;
    expected_aqi: number;
    reason: string;
  };
  key_drivers: PredictiveDriver[];
}

export interface AiPredictiveForecastResponse {
  location: string;
  history_days: number;
  model: string;
  as_of: string;
  telemetry: AiTelemetrySnippet | null;
  history_summary: {
    mean_aqi: number | null;
    min_aqi: number | null;
    max_aqi: number | null;
    sample_count: number;
    daily: Array<{
      date_ist: string;
      label: string;
      mean_aqi: number;
      min_aqi: number;
      max_aqi: number;
      mean_pm25: number;
      category: string;
    }>;
  };
  observed_24h: PredictiveObservedPoint[];
  forecast_24h: PredictiveForecastPoint[];
  analysis: PredictiveAnalysis;
}

export interface StaleDataNotice {
  url: string;
  reason: string;
  asOf?: string;
  requestId?: string;
  detectedAt: string;
}

type StaleListener = (notice: StaleDataNotice) => void;
const staleListeners = new Set<StaleListener>();
let lastStaleNotice: StaleDataNotice | null = null;

export function onStaleData(listener: StaleListener): () => void {
  staleListeners.add(listener);
  return () => {
    staleListeners.delete(listener);
  };
}

export function getLastStaleNotice(): StaleDataNotice | null {
  return lastStaleNotice;
}

function emitStaleNotice(notice: StaleDataNotice): void {
  lastStaleNotice = notice;
  for (const listener of staleListeners) {
    try {
      listener(notice);
    } catch {
      // Ignore subscriber errors so API responses are never disrupted
    }
  }
}

export class ApiClientError extends Error {
  status: number | null;
  code: string | null;
  requestId: string | null;

  constructor(
    message: string,
    options?: {status?: number | null; code?: string | null; requestId?: string | null},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = options?.status ?? null;
    this.code = options?.code ?? null;
    this.requestId = options?.requestId ?? null;
  }
}

export class ApiLocalityError extends ApiClientError {
  suggestions: string[];

  constructor(message: string, suggestions: string[], requestId?: string | null) {
    super(message, {status: 422, code: 'LOCALITY_NOT_FOUND', requestId});
    this.name = 'ApiLocalityError';
    this.suggestions = suggestions;
  }
}

function readHeader(
  headers: RawAxiosResponseHeaders | AxiosResponseHeaders | undefined,
  key: string,
): string | undefined {
  if (!headers) return undefined;
  const lowerKey = key.toLowerCase();
  if (typeof (headers as AxiosResponseHeaders).get === 'function') {
    const val = (headers as AxiosResponseHeaders).get(lowerKey);
    if (typeof val === 'string') return val;
  }
  const direct = headers[lowerKey] ?? headers[key];
  if (Array.isArray(direct)) return direct.join(', ');
  return typeof direct === 'string' ? direct : undefined;
}

export function hasStaleResponseHeader(
  headers: RawAxiosResponseHeaders | AxiosResponseHeaders | undefined,
): string | null {
  const xAirSenseStale = readHeader(headers, 'x-airsense-stale');
  if (xAirSenseStale && xAirSenseStale.toLowerCase() === 'true') {
    return 'Header X-AirSense-Stale indicated delayed station readings (>3h).';
  }

  const xDataStale = readHeader(headers, 'x-data-stale');
  if (xDataStale && ['true', '1', 'yes'].includes(xDataStale.toLowerCase())) {
    return 'Header X-Data-Stale indicated cached or delayed air quality data.';
  }

  const warning = readHeader(headers, 'warning');
  if (warning && /(^|\s)110\s/.test(warning)) {
    return `HTTP Warning header signaled stale response: ${warning}`;
  }

  return null;
}

export const apiHttp: AxiosInstance = axios.create({
  baseURL: API_BASE,
  timeout: 15_000,
  headers: {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
});

apiHttp.interceptors.response.use(
  (response: AxiosResponse) => {
    const headerReason = hasStaleResponseHeader(response.headers);
    const requestId = readHeader(response.headers, 'x-request-id');
    const data = response.data as Record<string, unknown> | null | undefined;
    const payloadStale = Boolean(data && typeof data === 'object' && data.stale === true);

    if (headerReason || payloadStale) {
      if (headerReason && data && typeof data === 'object' && !Array.isArray(data)) {
        data.stale = true;
      }
      emitStaleNotice({
        url: response.config.url || '',
        reason: headerReason || 'Station reading is older than 3 hours.',
        asOf:
          data && typeof data === 'object' && typeof data.as_of === 'string'
            ? data.as_of
            : undefined,
        requestId,
        detectedAt: new Date().toISOString(),
      });
    }

    return response;
  },
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const axiosErr = error as AxiosError<{detail?: unknown; message?: string}>;
      const status = axiosErr.response?.status ?? null;
      const requestId = readHeader(axiosErr.response?.headers, 'x-request-id') ?? null;
      const body = axiosErr.response?.data;

      if (status === 422 && body?.detail && typeof body.detail === 'object') {
        const detail = body.detail as {message?: string; suggestions?: string[]};
        return Promise.reject(
          new ApiLocalityError(
            detail.message || 'Unknown locality in Hyderabad.',
            Array.isArray(detail.suggestions) ? detail.suggestions : [],
            requestId,
          ),
        );
      }

      if (axiosErr.code === 'ECONNABORTED') {
        return Promise.reject(
          new ApiClientError('Request timed out while contacting AirSense API.', {
            status,
            code: 'TIMEOUT',
            requestId,
          }),
        );
      }

      if (!axiosErr.response) {
        return Promise.reject(
          new ApiClientError('Unable to reach AirSense API. Check your connection or backend.', {
            status: null,
            code: axiosErr.code || 'NETWORK_ERROR',
            requestId,
          }),
        );
      }

      const detailMessage =
        typeof body?.detail === 'string'
          ? body.detail
          : typeof body?.message === 'string'
            ? body.message
            : `API request failed (${status ?? 'unknown'})`;

      return Promise.reject(
        new ApiClientError(detailMessage, {
          status,
          code: axiosErr.code || `HTTP_${status ?? 'ERROR'}`,
          requestId,
        }),
      );
    }

    const fallbackMsg = error instanceof Error ? error.message : 'Unexpected API error.';
    return Promise.reject(new ApiClientError(fallbackMsg));
  },
);

export const apiClient = {
  getAqi: async (location: string): Promise<AQIResponse> => {
    const {data} = await apiHttp.get<AQIResponse>('/aqi', {params: {location}});
    return data;
  },

  getForecast: async (location: string, hours = 48): Promise<ForecastResponse> => {
    const {data} = await apiHttp.get<ForecastResponse>('/forecast', {
      params: {location, hours},
    });
    return data;
  },

  getHistory: async (location: string, days = 7): Promise<HistoryResponse> => {
    const {data} = await apiHttp.get<HistoryResponse>('/history', {
      params: {location, days},
    });
    return data;
  },

  getBestTime: async (
    location: string,
    activity: ActivityId,
    daylight: boolean,
  ): Promise<BestTimeResponse> => {
    const {data} = await apiHttp.get<BestTimeResponse>('/best-time', {
      params: {location, activity, daylight},
    });
    return data;
  },

  getStations: async (options?: {
    scope?: StationScope;
    lat?: number;
    lon?: number;
  }): Promise<StationsResponse> => {
    const {data} = await apiHttp.get<StationsResponse>('/stations', {
      params: options
        ? {
            scope: options.scope ?? 'hyderabad',
            ...(options.lat !== undefined && options.lon !== undefined
              ? {lat: options.lat, lon: options.lon}
              : {}),
          }
        : undefined,
    });
    return data;
  },

  searchLocations: async (q: string): Promise<{query: string; results: LocationSearchItem[]}> => {
    const {data} = await apiHttp.get<{query: string; results: LocationSearchItem[]}>(
      '/locations/search',
      {params: {q}},
    );
    return data;
  },

  reverseGeocodeGps: async (lat: number, lon: number): Promise<GpsReverseResponse> => {
    const {data} = await apiHttp.get<GpsReverseResponse>('/locations/reverse', {
      params: {lat, lon},
    });
    return data;
  },

  getDispersion: async (): Promise<DispersionResponse> => {
    const {data} = await apiHttp.get<DispersionResponse>('/dispersion');
    return data;
  },

  getAdvice: async (profile: HealthProfileId, aqi: number): Promise<AdviceResponse> => {
    const {data} = await apiHttp.post<AdviceResponse>('/advice', {profile, aqi});
    return data;
  },

  listSubscriptions: async (chatId?: string): Promise<SubscriptionsListResponse> => {
    const {data} = await apiHttp.get<SubscriptionsListResponse>('/subscribe', {
      params: chatId ? {chat_id: chatId} : undefined,
    });
    return data;
  },

  createSubscription: async (payload: {
    chat_id: string;
    locality: string;
    threshold: number;
  }): Promise<SubscriptionItem> => {
    const {data} = await apiHttp.post<SubscriptionItem>('/subscribe', payload);
    return data;
  },

  toggleSubscription: async (id: number, active: boolean): Promise<SubscriptionItem> => {
    const {data} = await apiHttp.patch<SubscriptionItem>(`/subscribe/${id}`, {active});
    return data;
  },

  deleteSubscription: async (id: number): Promise<{deleted: boolean; id: number}> => {
    const {data} = await apiHttp.delete<{deleted: boolean; id: number}>(`/subscribe/${id}`);
    return data;
  },

  getInsights: async (): Promise<InsightsResponse> => {
    const {data} = await apiHttp.get<InsightsResponse>('/insights');
    return data;
  },

  analyzeAirPhoto: async (payload: {
    imageBase64: string;
    mimeType: string;
    location: string;
    notes?: string;
  }): Promise<AiVisionResponse> => {
    const {data} = await apiHttp.post<AiVisionResponse>('/ai/vision-analyze', payload, {
      timeout: 45_000,
    });
    return data;
  },

  getAirNewsRadar: async (payload: {
    location: string;
    focus: AiNewsFocus;
  }): Promise<AiNewsRadarResponse> => {
    const {data} = await apiHttp.post<AiNewsRadarResponse>('/ai/news-radar', payload, {
      timeout: 45_000,
    });
    return data;
  },

  getDailyBriefing: async (payload: {
    location: string;
    profile: HealthProfileId;
    activity: ActivityId;
  }): Promise<AiDailyBriefingResponse> => {
    const {data} = await apiHttp.post<AiDailyBriefingResponse>('/ai/daily-briefing', payload, {
      timeout: 45_000,
    });
    return data;
  },

  generateBriefingAudio: async (payload: {
    script: string;
    voice: GeminiTtsVoice;
  }): Promise<AiAudioResponse> => {
    const {data} = await apiHttp.post<AiAudioResponse>('/ai/briefing-audio', payload, {
      timeout: 45_000,
    });
    return data;
  },

  transcribeAudio: async (payload: {
    audioBase64: string;
    mimeType: string;
  }): Promise<AiTranscribeResponse> => {
    const {data} = await apiHttp.post<AiTranscribeResponse>('/ai/transcribe', payload, {
      timeout: 30_000,
    });
    return data;
  },

  getPredictiveForecast: async (payload: {
    location: string;
    historyDays?: number;
  }): Promise<AiPredictiveForecastResponse> => {
    const {data} = await apiHttp.post<AiPredictiveForecastResponse>(
      '/ai/predictive-forecast',
      payload,
      {timeout: 45_000},
    );
    return data;
  },
};

export interface ChatToolTrace {
  tool: string;
  args: Record<string, unknown>;
  stale?: boolean;
  duration_ms?: number;
  locality?: string;
  chart_points?: Array<{
    target_ts: string;
    pm25_pred: number;
    aqi: number;
    category: string;
    color: string;
  }>;
}

export async function streamChatSse(
  params: {message: string; session_id: string},
  handlers: {
    onToolCall?: (trace: ChatToolTrace) => void;
    onWarning?: (msg: string) => void;
    onToken?: (text: string) => void;
    onError?: (msg: string) => void;
    onDone?: (reply: string, stale: boolean) => void;
  },
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`${API_BASE}/chat`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json', Accept: 'text/event-stream'},
    body: JSON.stringify(params),
    signal,
  });

  if (
    res.headers.get('x-airsense-stale')?.toLowerCase() === 'true' ||
    res.headers.get('x-data-stale')?.toLowerCase() === 'true'
  ) {
    emitStaleNotice({
      url: '/chat',
      reason: 'Stale air quality header reported by chat stream.',
      requestId: res.headers.get('x-request-id') ?? undefined,
      detectedAt: new Date().toISOString(),
    });
  }

  if (!res.ok || !res.body) {
    throw new ApiClientError(`Chat service error (${res.status})`, {status: res.status});
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const raw = dataLines.join('\n');
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (eventName === 'tool_call') {
        handlers.onToolCall?.(parsed as unknown as ChatToolTrace);
      } else if (eventName === 'warning') {
        handlers.onWarning?.(String(parsed.message || 'Stale station readings.'));
      } else if (eventName === 'token') {
        handlers.onToken?.(String(parsed.text || ''));
      } else if (eventName === 'error') {
        handlers.onError?.(String(parsed.message || parsed.error || 'Agent error'));
      } else if (eventName === 'done') {
        handlers.onDone?.(String(parsed.reply || ''), Boolean(parsed.stale));
      }
    } catch {
      // Ignore partial malformed frames
    }
  };

  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, {stream: true});
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) dispatchBlock(part);
    }
  }
  if (buffer.trim()) {
    dispatchBlock(buffer);
  }
}
