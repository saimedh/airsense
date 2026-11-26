import type {AQIResponse} from '../api/client';

interface PollutantCardsProps {
  data?: AQIResponse;
}

export function PollutantCards({data}: PollutantCardsProps) {
  const items = [
    {label: 'PM2.5', value: data?.pm25, unit: 'µg/m³', limit: 'CPCB 24h limit: 60'},
    {label: 'PM10', value: data?.pm10, unit: 'µg/m³', limit: 'CPCB 24h limit: 100'},
    {label: 'NO₂', value: data?.no2, unit: 'µg/m³', limit: 'CPCB 24h limit: 80'},
    {label: 'O₃', value: data?.o3, unit: 'µg/m³', limit: 'CPCB 8h limit: 100'},
  ];

  return (
    <section
      aria-label="Pollutant breakdown"
      className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-stone-200 dark:divide-neutral-800"
    >
      {items.map((item) => (
        <div key={item.label} className="p-4 md:p-5 space-y-1.5">
          <div className="text-xs font-medium tracking-wide uppercase text-stone-500 dark:text-stone-400">
            {item.label}
          </div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-stone-950 dark:text-stone-100">
            {item.value !== null && item.value !== undefined ? item.value.toFixed(1) : '—'}{' '}
            <span className="text-xs font-normal text-stone-500 dark:text-stone-400">
              {item.unit}
            </span>
          </div>
          <div className="text-[11px] text-stone-500 dark:text-stone-400">{item.limit}</div>
        </div>
      ))}
    </section>
  );
}
