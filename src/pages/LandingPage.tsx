import {useMutation, useQuery} from '@tanstack/react-query';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  MapPin,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  Wind,
} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import {useState, type FormEvent} from 'react';
import {apiClient} from '../api/client';
import {AqiBadge} from '../components/AqiBadge';
import type {NavTab} from '../components/Layout';
import {LocationSearchControl} from '../components/LocationSearchControl';
import {displayLocalityName, formatIstDateTime} from '../lib/aqi';
import {
  HEALTH_PROFILES,
  HYDERABAD_LOCALITIES,
  type CpcbCategory,
  type HealthProfileId,
} from '../styles/tokens';

const HERO_IMAGE = '/src/assets/images/hero_hyderabad_skyline_1795197866517.jpg';
const STATION_IMAGE = '/src/assets/images/feature_station_network_1795197865906.jpg';
const RUNNER_IMAGE = '/src/assets/images/feature_morning_run_1795197867412.jpg';

const SETTLE_EASE = [0.16, 1, 0.3, 1] as const;

const CPCB_REFERENCE: ReadonlyArray<{
  category: CpcbCategory;
  sampleAqi: number;
  aqiRange: string;
  pm25Range: string;
  guidance: string;
}> = [
  {
    category: 'Good',
    sampleAqi: 25,
    aqiRange: '0 – 50',
    pm25Range: '0 – 30 µg/m³',
    guidance: 'Minimal impact; all outdoor activities unobstructed.',
  },
  {
    category: 'Satisfactory',
    sampleAqi: 75,
    aqiRange: '51 – 100',
    pm25Range: '31 – 60 µg/m³',
    guidance: 'Minor discomfort for unusually sensitive airways.',
  },
  {
    category: 'Moderate',
    sampleAqi: 150,
    aqiRange: '101 – 200',
    pm25Range: '61 – 90 µg/m³',
    guidance: 'Breathing discomfort for people with asthma, heart disease, or children.',
  },
  {
    category: 'Poor',
    sampleAqi: 250,
    aqiRange: '201 – 300',
    pm25Range: '91 – 120 µg/m³',
    guidance: 'Discomfort for most residents on prolonged outdoor exposure.',
  },
  {
    category: 'Very Poor',
    sampleAqi: 350,
    aqiRange: '301 – 400',
    pm25Range: '121 – 250 µg/m³',
    guidance: 'Respiratory illness risk on prolonged exposure; avoid outdoor exercise.',
  },
  {
    category: 'Severe',
    sampleAqi: 450,
    aqiRange: '401 – 500',
    pm25Range: '251 – 500 µg/m³',
    guidance: 'Acute hazard for healthy adults and sensitive groups alike.',
  },
];

const SAMPLE_QUESTIONS = [
  'Safe to run in Gachibowli tomorrow 6am?',
  'Best hour for kids outside in Jubilee Hills today?',
  'Compare HITEC City vs Charminar PM2.5 right now',
];

interface LandingPageProps {
  locality: string;
  onSelectLocality: (loc: string) => void;
  onSelectProfile: (profile: HealthProfileId) => void;
  onEnterWorkspace: (tab: NavTab, options?: {locality?: string; prompt?: string}) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

function EditorialImage({
  src,
  alt,
  fallbackTitle,
  className = '',
}: {
  src: string;
  alt: string;
  fallbackTitle: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-2 bg-stone-100 dark:bg-neutral-900 text-stone-600 dark:text-stone-300 p-6 ${className}`}
      >
        <Wind className="h-8 w-8 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
        <span className="font-display italic text-sm text-center">{fallbackTitle}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function LandingPage({
  locality,
  onSelectLocality,
  onSelectProfile,
  onEnterWorkspace,
  theme,
  onToggleTheme,
}: LandingPageProps) {
  const [alertChatId, setAlertChatId] = useState('');
  const [alertLocality, setAlertLocality] = useState(locality);
  const [alertThreshold, setAlertThreshold] = useState(150);
  const [alertError, setAlertError] = useState<string | null>(null);
  const [alertSuccess, setAlertSuccess] = useState<string | null>(null);

  const aqiQuery = useQuery({
    queryKey: ['landing-aqi', locality],
    queryFn: () => apiClient.getAqi(locality),
  });

  const bestTimeQuery = useQuery({
    queryKey: ['landing-best-time', locality],
    queryFn: () => apiClient.getBestTime(locality, 'run', true),
  });

  const stationsQuery = useQuery({
    queryKey: ['landing-stations'],
    queryFn: () => apiClient.getStations(),
  });

  const subscribeMutation = useMutation({
    mutationFn: apiClient.createSubscription,
    onSuccess: (created) => {
      setAlertError(null);
      setAlertSuccess(
        `Subscribed Telegram chat ${created.chat_id} for ${created.locality} when AQI reaches ${created.threshold}.`,
      );
      setAlertChatId('');
    },
    onError: (err) => {
      setAlertSuccess(null);
      setAlertError(err instanceof Error ? err.message : 'Unable to save alert subscription.');
    },
  });

  const handleAlertSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = alertChatId.trim();
    if (!/^-?\d{5,15}$/.test(cleaned)) {
      setAlertSuccess(null);
      setAlertError('Enter a valid numeric Telegram Chat ID (5 to 15 digits).');
      return;
    }
    setAlertError(null);
    subscribeMutation.mutate({
      chat_id: cleaned,
      locality: alertLocality,
      threshold: alertThreshold,
    });
  };

  const liveAqi = aqiQuery.data;
  const topWindow = bestTimeQuery.data?.windows[0];
  const stations = stationsQuery.data?.stations ?? [];
  const activeStationCount = stations.filter((s) => s.latest_aqi !== null).length || 8;

  return (
    <div className="min-h-screen bg-[#FAF9F6] dark:bg-[#0C0C0B] text-stone-950 dark:text-stone-100">
      {/* Masthead Top Bar: Strict 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-neutral-800 bg-[#FAF9F6]/95 dark:bg-[#0C0C0B]/95 backdrop-blur">
        <div className="max-w-[1220px] mx-auto px-4 md:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display italic text-2xl font-semibold tracking-tight text-stone-950 dark:text-stone-50 whitespace-nowrap shrink-0"
          >
            AirSense
          </a>

          <nav
            aria-label="Landing Navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-stone-600 dark:text-stone-300"
          >
            <a
              href="#capabilities"
              className="hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#live-hyderabad"
              className="hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Live Hyderabad
            </a>
            <a
              href="#cpcb-scale"
              className="hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              CPCB Scale
            </a>
            <a
              href="#alerts-signup"
              className="hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Alerts
            </a>
          </nav>

          <motion.button
            type="button"
            whileHover={{y: -1}}
            whileTap={{scale: 0.98}}
            transition={{duration: 0.15, ease: SETTLE_EASE}}
            onClick={() => onEnterWorkspace('dashboard', {locality})}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0C0C0B]"
          >
            <span>Open Dashboard</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </motion.button>
        </div>
      </header>

      <main id="top" className="max-w-[1220px] mx-auto px-4 md:px-6">
        {/* Section 1: Broadsheet Front-Page Masthead & Live Locality Dispatch */}
        <section className="pt-8 md:pt-12 pb-12 md:pb-16">
          {/* Editorial Dateline */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-stone-300 dark:border-neutral-800 text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500 dark:text-stone-400">
            <span>Hyderabad Atmospheric Almanac</span>
            <span>CPCB PM2.5 Sub-Index · 17.3850° N, 78.4867° E</span>
          </div>

          {/* Broadsheet Headline + Editorial Standfirst */}
          <motion.div
            initial={{opacity: 0.92, y: 12}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.36, ease: SETTLE_EASE}}
            className="py-8 md:py-10 border-b border-stone-300 dark:border-neutral-800 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-end"
          >
            <h1 className="lg:col-span-8 font-display text-[clamp(2.45rem,4.9vw,4.1rem)] leading-[1.04] font-medium tracking-[-0.025em] text-stone-950 dark:text-stone-50 [text-wrap:balance]">
              Know the{' '}
              <em className="italic font-normal text-[#1E3A8A] dark:text-blue-400">
                cleanest hour
              </em>{' '}
              to step outside in Hyderabad.
            </h1>

            <p className="lg:col-span-4 text-sm md:text-[15px] leading-relaxed text-stone-600 dark:text-stone-300">
              Hourly telemetry across 8 Hyderabad monitoring zones, direct 48-hour PM2.5 forecasts,
              calibrated CPCB &amp; WHO health guidance, and a tool-grounded assistant where every
              number is cited from live observations.
            </p>
          </motion.div>

          {/* 12-Column Front-Page Spread: Gallery Frame + Live Locality Dispatch */}
          <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
            <motion.figure
              initial={{opacity: 0.92, y: 14}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.42, delay: 0.04, ease: SETTLE_EASE}}
              className="lg:col-span-7 flex flex-col"
            >
              <div className="group relative flex-1 min-h-[300px] md:min-h-[380px] rounded-sm overflow-hidden border border-stone-200 dark:border-neutral-800 bg-stone-900">
                <EditorialImage
                  src={HERO_IMAGE}
                  alt="Durgam Cheruvu cable bridge and Hyderabad skyline at early morning golden hour with a runner along the lakeside promenade"
                  fallbackTitle="Hyderabad Air Quality Monitoring Network"
                  className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.025]"
                />
              </div>
              <figcaption className="mt-3 flex items-baseline justify-between gap-4 text-xs text-stone-500 dark:text-stone-400">
                <span className="font-display italic text-[13px] text-stone-600 dark:text-stone-300">
                  Fig. 01 — Durgam Cheruvu &amp; HITEC City corridor during early-morning boundary
                  layer dispersion, Hyderabad.
                </span>
                <span className="font-mono tabular-nums shrink-0 hidden sm:inline">
                  IST (UTC+05:30)
                </span>
              </figcaption>
            </motion.figure>

            {/* Live Locality Dispatch Dossier */}
            <motion.aside
              initial={{opacity: 0.92, y: 14}}
              animate={{opacity: 1, y: 0}}
              transition={{duration: 0.42, delay: 0.08, ease: SETTLE_EASE}}
              aria-label="Live Hyderabad Locality Dispatch"
              className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 flex flex-col justify-between gap-6"
            >
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-stone-200 dark:border-neutral-800">
                  <span className="text-[11px] font-mono uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">
                    Live Locality Dispatch
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-stone-500 dark:text-stone-400">
                    {liveAqi ? formatIstDateTime(liveAqi.as_of) : 'Syncing…'}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="hero-locality"
                      className="block text-xs font-medium text-stone-500 dark:text-stone-400"
                    >
                      Location · Any City or Live GPS
                    </label>
                    <span className="text-[11px] font-mono text-stone-400">
                      {displayLocalityName(locality)}
                    </span>
                  </div>
                  <LocationSearchControl
                    locality={locality}
                    onSelectLocation={(token, label) => {
                      onSelectLocality(token);
                      setAlertLocality(label || displayLocalityName(token));
                    }}
                    placeholder="Search any city or tap Use GPS…"
                  />
                  <select
                    id="hero-locality"
                    value={
                      HYDERABAD_LOCALITIES.some(
                        (l) => l.name.toLowerCase() === locality.toLowerCase(),
                      )
                        ? locality
                        : ''
                    }
                    onChange={(e) => {
                      if (!e.target.value) return;
                      onSelectLocality(e.target.value);
                      setAlertLocality(e.target.value);
                    }}
                    className="w-full h-9 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 text-xs font-medium text-stone-700 dark:text-stone-300 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500 transition-colors"
                  >
                    <option value="">Quick Hyderabad zones…</option>
                    {HYDERABAD_LOCALITIES.map((loc) => (
                      <option key={loc.slug} value={loc.name}>
                        {loc.name}, Hyderabad
                      </option>
                    ))}
                  </select>
                </div>

                <AnimatePresence mode="wait">
                  <motion.div
                    key={`${liveAqi?.locality ?? locality}-${liveAqi?.aqi ?? 'loading'}`}
                    initial={{opacity: 0, y: 5}}
                    animate={{opacity: 1, y: 0}}
                    exit={{opacity: 0, y: -4}}
                    transition={{duration: 0.2, ease: SETTLE_EASE}}
                    className="space-y-5"
                  >
                    <div className="flex items-baseline justify-between gap-4 pt-1">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-5xl md:text-6xl font-mono font-semibold tabular-nums tracking-tight text-stone-950 dark:text-stone-50">
                          {liveAqi ? liveAqi.aqi : '—'}
                        </span>
                        <span className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                          CPCB AQI
                        </span>
                      </div>
                      {liveAqi ? (
                        <AqiBadge aqi={liveAqi.aqi} />
                      ) : (
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          Fetching telemetry…
                        </span>
                      )}
                    </div>

                    <dl className="divide-y divide-stone-200 dark:divide-neutral-800 border-y border-stone-200 dark:border-neutral-800 text-xs">
                      <div className="py-2.5 flex items-center justify-between gap-4">
                        <dt className="text-stone-500 dark:text-stone-400">PM2.5 Fine Particulate</dt>
                        <dd className="font-mono tabular-nums font-medium text-stone-950 dark:text-stone-100">
                          {liveAqi ? `${liveAqi.pm25.toFixed(1)} µg/m³` : '—'}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-4">
                        <dt className="text-stone-500 dark:text-stone-400">PM10 Coarse Particulate</dt>
                        <dd className="font-mono tabular-nums font-medium text-stone-950 dark:text-stone-100">
                          {liveAqi && liveAqi.pm10 !== null ? `${liveAqi.pm10.toFixed(1)} µg/m³` : '—'}
                        </dd>
                      </div>
                      <div className="py-2.5 flex items-center justify-between gap-4">
                        <dt className="text-stone-500 dark:text-stone-400">NO₂ · O₃ Gases</dt>
                        <dd className="font-mono tabular-nums font-medium text-stone-950 dark:text-stone-100">
                          {liveAqi
                            ? `${liveAqi.no2 !== null ? liveAqi.no2.toFixed(1) : '—'} · ${liveAqi.o3 !== null ? liveAqi.o3.toFixed(1) : '—'} µg/m³`
                            : '—'}
                        </dd>
                      </div>
                    </dl>
                  </motion.div>
                </AnimatePresence>
              </div>

              <div className="space-y-3">
                <motion.button
                  type="button"
                  whileHover={{y: -1}}
                  whileTap={{scale: 0.985}}
                  transition={{duration: 0.15, ease: SETTLE_EASE}}
                  onClick={() => onEnterWorkspace('dashboard', {locality})}
                  className="w-full h-11 px-5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-500"
                >
                  <span>Inspect 48-Hour Forecast</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </motion.button>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      onEnterWorkspace('chat', {
                        locality,
                        prompt: `Safe to run in ${displayLocalityName(locality)} tomorrow 6am?`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 font-medium text-stone-700 dark:text-stone-300 hover:text-[#1E3A8A] dark:hover:text-blue-400 transition-colors"
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Ask Assistant</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace('map', {locality})}
                    className="inline-flex items-center gap-1 font-medium text-stone-600 dark:text-stone-400 hover:text-stone-950 dark:hover:text-stone-100 transition-colors"
                  >
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Station Map</span>
                  </button>
                </div>
              </div>
            </motion.aside>
          </div>

          {/* 4-Column Operational Utility Ribbon */}
          <motion.div
            initial={{opacity: 0, y: 12}}
            animate={{opacity: 1, y: 0}}
            transition={{duration: 0.36, delay: 0.12, ease: SETTLE_EASE}}
            className="mt-10 grid grid-cols-2 lg:grid-cols-4 border-y border-stone-300 dark:border-neutral-800 divide-y lg:divide-y-0 divide-x divide-stone-200 dark:divide-neutral-800"
          >
            <div className="py-5 px-4 md:px-5">
              <div className="text-2xl font-semibold font-mono tabular-nums text-stone-950 dark:text-stone-50">
                {activeStationCount}
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                Hyderabad stations tracked hourly
              </div>
            </div>
            <div className="py-5 px-4 md:px-5">
              <div className="text-2xl font-semibold font-mono tabular-nums text-stone-950 dark:text-stone-50">
                48 h
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                Direct multi-horizon PM2.5 outlook
              </div>
            </div>
            <div className="py-5 px-4 md:px-5">
              <div className="text-2xl font-semibold font-mono tabular-nums text-stone-950 dark:text-stone-50">
                6
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                CPCB &amp; WHO health guidance profiles
              </div>
            </div>
            <div className="py-5 px-4 md:px-5">
              <div className="text-2xl font-semibold font-mono tabular-nums text-stone-950 dark:text-stone-50">
                100%
              </div>
              <div className="mt-1 text-xs text-stone-600 dark:text-stone-400">
                Tool-grounded numeric citations in chat
              </div>
            </div>
          </motion.div>
        </section>

        {/* Section 2: Editorial Monograph Capabilities */}
        <section
          id="capabilities"
          className="py-12 md:py-16 border-t border-stone-300 dark:border-neutral-800"
        >
          <motion.div
            initial={{opacity: 0, y: 14}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, amount: 0.2}}
            transition={{duration: 0.36, ease: SETTLE_EASE}}
            className="max-w-2xl mb-10"
          >
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#1E3A8A] dark:text-blue-400">
              System Architecture &amp; Capabilities
            </p>
            <h2 className="font-display mt-2 text-3xl md:text-4xl font-medium tracking-tight text-stone-950 dark:text-stone-50 [text-wrap:balance]">
              Built for daily outdoor decisions, backed by transparent forecasting.
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* 01. Wide Card */}
            <motion.article
              initial={{opacity: 0, y: 16}}
              whileInView={{opacity: 1, y: 0}}
              viewport={{once: true, amount: 0.15}}
              whileHover={{y: -2}}
              transition={{duration: 0.34, ease: SETTLE_EASE}}
              className="group lg:col-span-7 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/9] w-full overflow-hidden bg-stone-100 dark:bg-neutral-900 border-b border-stone-200 dark:border-neutral-800">
                <EditorialImage
                  src={STATION_IMAGE}
                  alt="Urban air quality monitoring sensor and meteorological anemometer overlooking Hyderabad towers"
                  fallbackTitle="Direct Multi-Horizon Forecasting"
                  className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.025]"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-2.5">
                  <p className="font-display italic text-xs text-stone-500 dark:text-stone-400">
                    Fig. 02 — Urban station anemometer &amp; particulate intake array.
                  </p>
                  <h3 className="font-display text-xl font-medium text-stone-950 dark:text-stone-50">
                    01. Direct Multi-Horizon PM2.5 Forecasting
                  </h3>
                  <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                    Separate models for 1h, 6h, 12h, 24h, and 48h horizons prevent recursive drift.
                    Persistence, Seasonal Naive, Ridge, Optuna-tuned XGBoost, and 48h-window PyTorch
                    LSTM are evaluated on strict chronological splits with SHAP attribution.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-5 pt-3 border-t border-stone-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace('insights', {locality})}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1E3A8A] dark:text-blue-400 hover:underline underline-offset-4 whitespace-nowrap"
                  >
                    <span>View Model Insights</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onEnterWorkspace('map', {locality})}
                    className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white whitespace-nowrap"
                  >
                    <span>Inspect 8 Stations</span>
                  </button>
                </div>
              </div>
            </motion.article>

            {/* 02. Narrow Live Best-Time Card */}
            <motion.article
              initial={{opacity: 0, y: 16}}
              whileInView={{opacity: 1, y: 0}}
              viewport={{once: true, amount: 0.15}}
              whileHover={{y: -2}}
              transition={{duration: 0.34, delay: 0.06, ease: SETTLE_EASE}}
              className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <h3 className="font-display text-xl font-medium text-stone-950 dark:text-stone-50">
                  02. Cleanest Outdoor Time Window
                </h3>
                <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  Boundary-layer dispersion shifts PM2.5 sharply between dawn inversion and midday
                  mixing. AirSense ranks contiguous daylight windows in IST for runs, walks, kids’
                  play, and commutes.
                </p>
              </div>

              <div className="rounded-sm bg-[#FAF9F6] dark:bg-[#0C0C0B] border border-stone-200 dark:border-neutral-800 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400">
                  <span>Top running window · {displayLocalityName(locality)}</span>
                  <Clock className="h-3.5 w-3.5 shrink-0 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                </div>
                <AnimatePresence mode="wait">
                  {topWindow ? (
                    <motion.div
                      key={`${locality}-${topWindow.start_ts}`}
                      initial={{opacity: 0, y: 4}}
                      animate={{opacity: 1, y: 0}}
                      exit={{opacity: 0, y: -4}}
                      transition={{duration: 0.18, ease: SETTLE_EASE}}
                      className="space-y-3"
                    >
                      <div className="text-base font-semibold text-stone-950 dark:text-stone-50 font-mono tabular-nums">
                        {topWindow.start_ist} – {topWindow.end_ist}
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <AqiBadge aqi={topWindow.mean_aqi} size="sm" />
                        <span className="text-xs font-mono tabular-nums text-stone-600 dark:text-stone-300">
                          Mean AQI {topWindow.mean_aqi} · {topWindow.mean_pm25.toFixed(1)} µg/m³
                        </span>
                      </div>
                      <p className="text-xs text-stone-600 dark:text-stone-400">
                        {topWindow.verdict}
                      </p>
                    </motion.div>
                  ) : (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      Calculating upcoming cleanest hours for {displayLocalityName(locality)}…
                    </p>
                  )}
                </AnimatePresence>
              </div>

              <motion.button
                type="button"
                whileTap={{scale: 0.985}}
                transition={{duration: 0.14}}
                onClick={() => onEnterWorkspace('dashboard', {locality})}
                className="w-full py-2.5 px-4 rounded-sm border border-stone-300 dark:border-neutral-700 text-sm font-medium text-stone-950 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>Open 48-Hour Planner</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </motion.button>
            </motion.article>

            {/* 03. Narrow Assistant Launcher Card */}
            <motion.article
              initial={{opacity: 0, y: 16}}
              whileInView={{opacity: 1, y: 0}}
              viewport={{once: true, amount: 0.15}}
              whileHover={{y: -2}}
              transition={{duration: 0.34, ease: SETTLE_EASE}}
              className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 flex flex-col justify-between gap-6"
            >
              <div className="space-y-3">
                <h3 className="font-display text-xl font-medium text-stone-950 dark:text-stone-50">
                  03. Tool-Grounded Air Quality Assistant
                </h3>
                <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                  Ask natural questions about any Hyderabad neighborhood. The assistant executes
                  live AQI, forecast, best-time, and health-advice tools and exposes every tool
                  call alongside its answer.
                </p>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-stone-500 dark:text-stone-400">
                  Try a live query
                </div>
                {SAMPLE_QUESTIONS.map((q) => (
                  <motion.button
                    key={q}
                    type="button"
                    whileHover={{x: 2}}
                    whileTap={{scale: 0.99}}
                    transition={{duration: 0.14, ease: SETTLE_EASE}}
                    onClick={() => onEnterWorkspace('chat', {locality, prompt: q})}
                    className="w-full text-left px-3.5 py-2.5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] hover:border-[#1E3A8A] dark:hover:border-blue-500 text-sm text-stone-800 dark:text-stone-200 flex items-center justify-between gap-3 transition-colors"
                  >
                    <span className="truncate">{q}</span>
                    <ArrowRight
                      className="h-3.5 w-3.5 shrink-0 text-[#1E3A8A] dark:text-blue-400"
                      aria-hidden="true"
                    />
                  </motion.button>
                ))}
              </div>
            </motion.article>

            {/* 04. Wide Health Guidance Card */}
            <motion.article
              initial={{opacity: 0, y: 16}}
              whileInView={{opacity: 1, y: 0}}
              viewport={{once: true, amount: 0.15}}
              whileHover={{y: -2}}
              transition={{duration: 0.34, delay: 0.06, ease: SETTLE_EASE}}
              className="group lg:col-span-7 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] overflow-hidden flex flex-col"
            >
              <div className="aspect-[16/9] w-full overflow-hidden bg-stone-100 dark:bg-neutral-900 border-b border-stone-200 dark:border-neutral-800">
                <EditorialImage
                  src={RUNNER_IMAGE}
                  alt="Runner pausing on a tree-lined lakeside running path during early morning golden hour"
                  fallbackTitle="Personalized CPCB & WHO Health Guidance"
                  className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.025]"
                />
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-2.5">
                  <p className="font-display italic text-xs text-stone-500 dark:text-stone-400">
                    Fig. 03 — Early-morning endurance exposure along tree-lined lakeside corridor.
                  </p>
                  <h3 className="font-display text-xl font-medium text-stone-950 dark:text-stone-50">
                    04. Personalized CPCB &amp; WHO Health Guidance
                  </h3>
                  <p className="text-sm leading-relaxed text-stone-600 dark:text-stone-300">
                    Actionable recommendations calibrated to exposure sensitivity—from outdoor
                    runners and school-age children to asthma management and older adults—with
                    proactive Telegram threshold alerts.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-3 border-t border-stone-200 dark:border-neutral-800">
                  {HEALTH_PROFILES.map((p) => (
                    <motion.button
                      key={p.id}
                      type="button"
                      whileHover={{y: -1}}
                      whileTap={{scale: 0.97}}
                      transition={{duration: 0.14}}
                      onClick={() => {
                        onSelectProfile(p.id);
                        onEnterWorkspace('dashboard', {locality});
                      }}
                      className="px-3 py-1.5 rounded-sm border border-stone-200 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] hover:border-[#1E3A8A] dark:hover:border-blue-500 text-xs font-medium text-stone-800 dark:text-stone-200 transition-colors whitespace-nowrap"
                    >
                      {p.label}
                    </motion.button>
                  ))}
                </div>
              </div>
            </motion.article>
          </div>
        </section>

        {/* Section 3: Live Hyderabad Station Ledger */}
        <section
          id="live-hyderabad"
          className="py-12 md:py-16 border-t border-stone-300 dark:border-neutral-800"
        >
          <motion.div
            initial={{opacity: 0, y: 14}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, amount: 0.2}}
            transition={{duration: 0.34, ease: SETTLE_EASE}}
            className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8"
          >
            <div className="max-w-2xl">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#1E3A8A] dark:text-blue-400">
                Live Telemetry Across Hyderabad
              </p>
              <h2 className="font-display mt-2 text-3xl md:text-4xl font-medium tracking-tight text-stone-950 dark:text-stone-50">
                Current readings from all 8 monitoring zones
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-5 self-start md:self-auto">
              <button
                type="button"
                onClick={() => onEnterWorkspace('report', {locality})}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#1E3A8A] dark:text-blue-400 hover:underline underline-offset-4 whitespace-nowrap"
              >
                <span>Open Full Live Report</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onEnterWorkspace('map', {locality})}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white hover:underline underline-offset-4 whitespace-nowrap"
              >
                <span>Station Map</span>
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </motion.div>

          <motion.div
            initial={{opacity: 0, y: 14}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, amount: 0.15}}
            transition={{duration: 0.36, ease: SETTLE_EASE}}
            className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] overflow-hidden"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-neutral-800 text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    <th className="py-3.5 px-5 font-medium">Locality</th>
                    <th className="py-3.5 px-5 font-medium">CPCB AQI</th>
                    <th className="py-3.5 px-5 font-medium">Category</th>
                    <th className="py-3.5 px-5 font-medium">PM2.5 (µg/m³)</th>
                    <th className="py-3.5 px-5 font-medium">Last Reading (IST)</th>
                    <th className="py-3.5 px-5 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-neutral-800 text-sm">
                  {stationsQuery.isLoading && (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 px-5 text-center text-stone-500 dark:text-stone-400"
                      >
                        Loading live Hyderabad station readings…
                      </td>
                    </tr>
                  )}
                  {stationsQuery.isError && (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 px-5 text-center text-rose-600 dark:text-rose-400"
                      >
                        Unable to load live station readings right now.
                      </td>
                    </tr>
                  )}
                  {stations.map((st) => (
                    <tr
                      key={st.id}
                      className="hover:bg-[#FAF9F6] dark:hover:bg-neutral-900/60 transition-colors"
                    >
                      <td className="py-3.5 px-5 font-medium text-stone-950 dark:text-stone-100 whitespace-nowrap">
                        {st.name}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums font-semibold text-stone-950 dark:text-stone-50">
                        {st.latest_aqi ?? '—'}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        {st.latest_aqi !== null ? (
                          <AqiBadge aqi={st.latest_aqi} size="sm" />
                        ) : (
                          <span className="text-xs text-stone-500">Unavailable</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums text-stone-700 dark:text-stone-300">
                        {st.latest_pm25 !== null ? st.latest_pm25.toFixed(1) : '—'}
                      </td>
                      <td className="py-3.5 px-5 font-mono tabular-nums text-xs text-stone-500 dark:text-stone-400 whitespace-nowrap">
                        {st.as_of ? formatIstDateTime(st.as_of) : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEnterWorkspace('dashboard', {locality: st.name})}
                          className="text-xs font-medium text-[#1E3A8A] dark:text-blue-400 hover:underline underline-offset-4"
                        >
                          View 48h Forecast
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </motion.div>
        </section>

        {/* Section 4: CPCB Official Reference Scale */}
        <section
          id="cpcb-scale"
          className="py-12 md:py-16 border-t border-stone-300 dark:border-neutral-800"
        >
          <motion.div
            initial={{opacity: 0, y: 14}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, amount: 0.2}}
            transition={{duration: 0.34, ease: SETTLE_EASE}}
            className="max-w-2xl mb-8"
          >
            <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#1E3A8A] dark:text-blue-400">
              India National Air Quality Standard
            </p>
            <h2 className="font-display mt-2 text-3xl md:text-4xl font-medium tracking-tight text-stone-950 dark:text-stone-50">
              Official CPCB PM2.5 Sub-Index Breakpoints
            </h2>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CPCB_REFERENCE.map((band, idx) => (
              <motion.div
                key={band.category}
                initial={{opacity: 0, y: 12}}
                whileInView={{opacity: 1, y: 0}}
                viewport={{once: true, amount: 0.15}}
                whileHover={{y: -2}}
                transition={{duration: 0.28, delay: idx * 0.04, ease: SETTLE_EASE}}
                className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <AqiBadge aqi={band.sampleAqi} size="sm" />
                  <span className="text-xs font-mono tabular-nums font-semibold text-stone-800 dark:text-stone-200">
                    AQI {band.aqiRange}
                  </span>
                </div>
                <div className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                  PM2.5 {band.pm25Range}
                </div>
                <p className="text-sm text-stone-600 dark:text-stone-300 leading-relaxed">
                  {band.guidance}
                </p>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Section 5: Interactive Alert Dispatch */}
        <section
          id="alerts-signup"
          className="py-12 md:py-16 border-t border-stone-300 dark:border-neutral-800"
        >
          <motion.div
            initial={{opacity: 0, y: 14}}
            whileInView={{opacity: 1, y: 0}}
            viewport={{once: true, amount: 0.15}}
            transition={{duration: 0.36, ease: SETTLE_EASE}}
            className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-6 md:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
          >
            <div className="lg:col-span-6 space-y-4">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#1E3A8A] dark:text-blue-400">
                Proactive Telegram Notifications
              </p>
              <h2 className="font-display text-3xl md:text-4xl font-medium tracking-tight text-stone-950 dark:text-stone-50 [text-wrap:balance]">
                Get alerted before Hyderabad air turns poor.
              </h2>
              <p className="text-sm md:text-base leading-relaxed text-stone-600 dark:text-stone-300">
                Set a locality and CPCB AQI threshold. AirSense checks hourly forecasts and sends a
                Telegram alert with a 12-hour cooldown so you never receive spam during prolonged
                episodes.
              </p>
              <div className="flex items-center gap-2 text-xs text-stone-500 dark:text-stone-400 pt-1">
                <ShieldCheck
                  className="h-4 w-4 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  Pause, update, or unsubscribe anytime from the Alerts workspace or /unsubscribe in
                  Telegram.
                </span>
              </div>
            </div>

            <form onSubmit={handleAlertSubmit} className="lg:col-span-6 space-y-4" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="landing-chat-id"
                    className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Telegram Chat ID
                  </label>
                  <input
                    id="landing-chat-id"
                    type="text"
                    inputMode="numeric"
                    value={alertChatId}
                    onChange={(e) => setAlertChatId(e.target.value)}
                    placeholder="e.g. 582910442"
                    className="w-full h-10 rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 text-sm font-mono tabular-nums text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="landing-alert-locality"
                    className="block text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Hyderabad Locality
                  </label>
                  <select
                    id="landing-alert-locality"
                    value={alertLocality}
                    onChange={(e) => setAlertLocality(e.target.value)}
                    className="w-full h-10 rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 text-sm text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
                  >
                    {HYDERABAD_LOCALITIES.map((loc) => (
                      <option key={loc.slug} value={loc.name}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-semibold text-stone-700 dark:text-stone-300 mb-1.5">
                  <label htmlFor="landing-threshold">Alert Threshold (CPCB AQI)</label>
                  <span className="font-mono tabular-nums text-[#1E3A8A] dark:text-blue-400">
                    ≥ {alertThreshold} AQI
                  </span>
                </div>
                <input
                  id="landing-threshold"
                  type="range"
                  min={50}
                  max={350}
                  step={10}
                  value={alertThreshold}
                  onChange={(e) => setAlertThreshold(Number(e.target.value))}
                  className="w-full accent-[#1E3A8A] dark:accent-blue-500"
                />
              </div>

              {alertError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {alertError}
                </p>
              )}
              {alertSuccess && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-sm border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-950 dark:text-blue-200"
                >
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 mt-0.5 text-[#1E3A8A] dark:text-blue-400"
                    aria-hidden="true"
                  />
                  <span>{alertSuccess}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <motion.button
                  type="submit"
                  whileHover={{y: -1}}
                  whileTap={{scale: 0.985}}
                  transition={{duration: 0.14}}
                  disabled={subscribeMutation.isPending}
                  className="h-10 px-5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {subscribeMutation.isPending ? 'Saving Alert…' : 'Enable Telegram Alert'}
                </motion.button>
                <button
                  type="button"
                  onClick={() => onEnterWorkspace('alerts', {locality: alertLocality})}
                  className="h-10 px-4 rounded-sm border border-stone-300 dark:border-neutral-700 text-sm font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap"
                >
                  Manage All Alerts
                </button>
              </div>
            </form>
          </motion.div>
        </section>
      </main>

      {/* Quiet Colophon Footer */}
      <footer className="border-t border-stone-300 dark:border-neutral-800 mt-10">
        <div className="max-w-[1220px] mx-auto px-4 md:px-6 py-10 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="font-display italic text-xl font-semibold tracking-tight text-stone-950 dark:text-stone-50">
              AirSense
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md">
              Hyderabad urban air quality forecasting &amp; CPCB health advisory platform.
              Telemetry sourced from Open-Meteo &amp; CPCB monitoring stations; timestamps in IST.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-stone-600 dark:text-stone-300">
            <button
              type="button"
              onClick={() => onEnterWorkspace('dashboard', {locality})}
              className="hover:text-stone-950 dark:hover:text-white transition-colors"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('map', {locality})}
              className="hover:text-stone-950 dark:hover:text-white transition-colors"
            >
              Map
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('chat', {locality})}
              className="hover:text-stone-950 dark:hover:text-white transition-colors"
            >
              Assistant
            </button>
            <button
              type="button"
              onClick={() => onEnterWorkspace('insights', {locality})}
              className="hover:text-stone-950 dark:hover:text-white transition-colors"
            >
              Model Insights
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Dark</span>
                </>
              )}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
