import {AlertTriangle, CheckCircle2, Info, OctagonAlert, ShieldAlert} from 'lucide-react';
import {aqiToCpcbMeta} from '../lib/aqi';

interface AqiBadgeProps {
  aqi: number;
  size?: 'sm' | 'md';
}

export function AqiBadge({aqi, size = 'md'}: AqiBadgeProps) {
  const meta = aqiToCpcbMeta(aqi);

  const Icon =
    meta.category === 'Good'
      ? CheckCircle2
      : meta.category === 'Satisfactory'
        ? Info
        : meta.category === 'Moderate'
          ? AlertTriangle
          : meta.category === 'Poor'
            ? ShieldAlert
            : OctagonAlert;

  const sizeClass =
    size === 'sm' ? 'px-2 py-0.5 text-xs gap-1' : 'px-2.5 py-1 text-xs font-semibold gap-1.5';

  return (
    <span
      className={`inline-flex items-center rounded-md font-medium whitespace-nowrap shrink-0 ${sizeClass}`}
      style={{backgroundColor: meta.color, color: meta.textColor}}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{meta.category}</span>
    </span>
  );
}
