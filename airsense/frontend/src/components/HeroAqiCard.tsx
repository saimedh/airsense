import {AlertCircle} from 'lucide-react';
import {AnimatePresence, motion} from 'motion/react';
import type {AQIResponse} from '../api/client';
import {displayLocalityName, formatIstDateTime} from '../lib/aqi';
import {AqiBadge} from './AqiBadge';
import {LocationSearchControl} from './LocationSearchControl';

interface HeroAqiCardProps {
  data?: AQIResponse;
  isLoading: boolean;
  error: Error | null;
  suggestions?: string[];
  locality: string;
  onSearchLocality: (loc: string) => void;
}

export function HeroAqiCard({
  data,
  isLoading,
  error,
  suggestions = [],
  locality,
  onSearchLocality,
}: HeroAqiCardProps) {
  return (
    <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 flex flex-col justify-between gap-5 h-full">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold text-stone-950 dark:text-stone-100">
            Current Air Quality
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            CPCB PM2.5 Sub-Index · Global &amp; Live GPS Grid
          </p>
        </div>

        <LocationSearchControl
          locality={locality}
          onSelectLocation={(token) => onSearchLocality(token)}
          placeholder="Search any city or tap GPS…"
          showSubmitButton
          className="w-full sm:w-80"
        />
      </div>

      {error && (
        <div className="rounded-sm border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-2">
          <div className="flex items-start gap-2 text-sm text-amber-900 dark:text-amber-200">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <span>{error.message}</span>
          </div>
          {suggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-amber-800 dark:text-amber-300">Did you mean:</span>
              {suggestions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onSearchLocality(s)}
                  className="px-2.5 py-1 rounded-sm border border-amber-300 dark:border-amber-700 bg-white dark:bg-neutral-900 text-xs font-medium text-stone-900 dark:text-stone-100 hover:bg-amber-100 dark:hover:bg-neutral-800 transition-colors"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {isLoading && !data && (
        <div className="animate-pulse space-y-4 py-2">
          <div className="h-14 w-36 bg-stone-200 dark:bg-neutral-800 rounded-sm" />
          <div className="h-4 w-64 bg-stone-200 dark:bg-neutral-800 rounded-sm" />
        </div>
      )}

      <AnimatePresence mode="wait">
        {data && (
          <motion.div
            key={`${data.locality}-${data.as_of}-${data.aqi}`}
            initial={{opacity: 0, y: 6}}
            animate={{opacity: 1, y: 0}}
            exit={{opacity: 0, y: -4}}
            transition={{duration: 0.2, ease: [0.16, 1, 0.3, 1]}}
            className="space-y-5"
          >
            {data.stale && (
              <div className="rounded-sm border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Sensor readings are more than 3 hours old (last updated {formatIstDateTime(data.as_of)}).
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-6">
              <div className="flex items-center gap-3">
                <span className="font-mono tabular-nums text-5xl md:text-6xl font-bold tracking-tight text-stone-950 dark:text-stone-50">
                  {data.aqi}
                </span>
                <div className="space-y-1">
                  <AqiBadge aqi={data.aqi} />
                  <div className="text-xs text-stone-500 dark:text-stone-400">CPCB AQI</div>
                </div>
              </div>

              <div className="text-left sm:text-right space-y-1">
                <div className="font-mono tabular-nums text-2xl font-semibold text-stone-950 dark:text-stone-100">
                  {data.pm25.toFixed(1)}{' '}
                  <span className="text-sm font-normal text-stone-500 dark:text-stone-400">
                    µg/m³
                  </span>
                </div>
                <div className="text-xs text-stone-500 dark:text-stone-400">Primary PM2.5 reading</div>
              </div>
            </div>

            <div className="pt-3 border-t border-stone-200 dark:border-neutral-800 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-stone-500 dark:text-stone-400">
              <span className="font-medium text-stone-800 dark:text-stone-200">
                {displayLocalityName(data.locality)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{data.station_name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {data.lat.toFixed(4)}°, {data.lon.toFixed(4)}°
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{formatIstDateTime(data.as_of)}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
