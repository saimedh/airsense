import {CalendarPlus, Clock, Download} from 'lucide-react';
import {useState} from 'react';
import type {BestTimeResponse} from '../api/client';
import {
  buildGoogleCalendarUrl,
  downloadCleanWindowIcs,
} from '../lib/calendarExport';
import {ACTIVITIES, type ActivityId} from '../styles/tokens';
import {AqiBadge} from './AqiBadge';

interface BestTimeCardProps {
  data?: BestTimeResponse;
  isLoading: boolean;
  activity: ActivityId;
  onChangeActivity: (a: ActivityId) => void;
  daylight: boolean;
  onToggleDaylight: (val: boolean) => void;
}

export function BestTimeCard({
  data,
  isLoading,
  activity,
  onChangeActivity,
  daylight,
  onToggleDaylight,
}: BestTimeCardProps) {
  const [downloadedIdx, setDownloadedIdx] = useState<number | null>(null);

  return (
    <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 flex flex-col justify-between gap-4 h-full">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-lg font-semibold text-stone-950 dark:text-stone-100">
              Best Time Outside (Next 24h)
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Cleanest contiguous windows · Export directly to your calendar
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={daylight}
              onChange={(e) => onToggleDaylight(e.target.checked)}
              className="h-4 w-4 rounded-sm border-stone-300 text-[#1E3A8A] focus:ring-blue-900"
            />
            <span>Daylight only (06–19 IST)</span>
          </label>
        </div>

        <div
          className="flex flex-wrap items-center gap-1 p-1 rounded-sm bg-stone-100 dark:bg-neutral-800"
          role="group"
          aria-label="Outdoor activity type"
        >
          {ACTIVITIES.map((act) => (
            <button
              key={act.id}
              type="button"
              onClick={() => onChangeActivity(act.id)}
              className={`flex-1 px-2.5 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                activity === act.id
                  ? 'bg-white dark:bg-[#141413] text-stone-950 dark:text-white shadow-sm'
                  : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
              }`}
            >
              {act.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && !data && (
        <div className="space-y-2.5 animate-pulse">
          <div className="h-14 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
          <div className="h-14 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
        </div>
      )}

      {data && data.windows.length === 0 && (
        <div className="text-sm text-stone-600 dark:text-stone-400 py-4">
          No clean daylight windows met the threshold; consider indoor alternatives or uncheck
          daylight filter.
        </div>
      )}

      {data && data.windows.length > 0 && (
        <div className="divide-y divide-stone-100 dark:divide-neutral-800">
          {data.windows.map((win, idx) => {
            const eventInput = {
              locality: data.locality,
              activity,
              window: win,
              recurrence: 'once' as const,
            };
            const gcalHref = buildGoogleCalendarUrl(eventInput);
            return (
              <div
                key={`${win.start_ts}-${idx}`}
                className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-stone-950 dark:text-stone-100 font-mono tabular-nums">
                    <Clock
                      className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      {win.start_ist} – {win.end_ist}
                    </span>
                  </div>
                  <div className="text-xs text-stone-600 dark:text-stone-400">
                    Window #{idx + 1} · {win.verdict}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <div className="font-mono tabular-nums text-sm font-bold text-slate-900 dark:text-slate-100">
                        {win.mean_aqi} AQI
                      </div>
                      <div className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {win.mean_pm25.toFixed(1)} µg/m³
                      </div>
                    </div>
                    <AqiBadge aqi={win.mean_aqi} size="sm" />
                  </div>

                  <div className="flex items-center gap-1 pl-1 border-l border-stone-200 dark:border-neutral-800">
                    <button
                      type="button"
                      title="Download .ics calendar invite (60 min)"
                      onClick={() => {
                        downloadCleanWindowIcs(eventInput);
                        setDownloadedIdx(idx);
                        window.setTimeout(() => setDownloadedIdx(null), 2500);
                      }}
                      className="p-1.5 rounded-sm border border-stone-200 dark:border-neutral-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
                      aria-label={`Download .ics invite for ${win.start_ist}`}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    <a
                      href={gcalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Add 60-min window to Google Calendar"
                      aria-label={`Add ${win.start_ist} window to Google Calendar`}
                      className="p-1.5 rounded-sm border border-stone-200 dark:border-neutral-700 text-[#1E3A8A] dark:text-blue-400 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
                {downloadedIdx === idx && (
                  <span className="sr-only">Calendar file downloaded</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
