import {Check} from 'lucide-react';
import type {AdviceResponse} from '../api/client';
import {HEALTH_PROFILES, type HealthProfileId} from '../styles/tokens';
import {AqiBadge} from './AqiBadge';

interface AdviceCardProps {
  advice?: AdviceResponse;
  profile: HealthProfileId;
  onChangeProfile: (p: HealthProfileId) => void;
  isLoading: boolean;
}

export function AdviceCard({advice, profile, onChangeProfile, isLoading}: AdviceCardProps) {
  return (
    <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold text-stone-950 dark:text-stone-100">
            Personalized Health Guidance
          </h2>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Deterministic CPCB &amp; WHO exposure guidance
          </p>
        </div>

        <select
          aria-label="Health profile selector"
          value={profile}
          onChange={(e) => onChangeProfile(e.target.value as HealthProfileId)}
          className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 py-1.5 text-xs font-medium text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-blue-900 dark:focus:ring-blue-400"
        >
          {HEALTH_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </div>

      {isLoading && !advice && (
        <div className="animate-pulse space-y-3">
          <div className="h-5 w-48 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
          <div className="h-12 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
        </div>
      )}

      {advice && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <AqiBadge aqi={advice.aqi} size="sm" />
            <span className="text-sm font-semibold text-stone-950 dark:text-stone-100">
              {advice.verdict}
            </span>
          </div>

          <p className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
            {advice.summary}
          </p>

          <ul className="space-y-2 border-t border-stone-100 dark:border-neutral-800 pt-3">
            {advice.actions.map((act) => (
              <li
                key={act}
                className="flex items-start gap-2.5 text-sm text-stone-700 dark:text-stone-300"
              >
                <Check
                  className="h-4 w-4 text-[#1E3A8A] dark:text-blue-400 mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{act}</span>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-stone-100 dark:border-neutral-800 text-[11px] text-stone-500 dark:text-stone-400 space-y-1">
            <div>{advice.disclaimer}</div>
            <div>Sources: {advice.sources.join(' · ')}</div>
          </div>
        </div>
      )}
    </section>
  );
}
