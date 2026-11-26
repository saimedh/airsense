import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Flame,
  Info,
  ShieldAlert,
} from 'lucide-react';
import {CPCB_COLORS, CPCB_TEXT_ON_BG, type CpcbCategory} from '../styles/tokens';

interface AqiCategoryMarkProps {
  category: string;
  color?: string;
  compact?: boolean;
}

export function AqiCategoryMark({category, color, compact = false}: AqiCategoryMarkProps) {
  const cat = (category in CPCB_COLORS ? category : 'Moderate') as CpcbCategory;
  const bg = color || CPCB_COLORS[cat];
  const fg = CPCB_TEXT_ON_BG[cat];

  const Icon =
    cat === 'Good'
      ? CheckCircle2
      : cat === 'Satisfactory'
        ? Info
        : cat === 'Moderate'
          ? AlertTriangle
          : cat === 'Poor'
            ? ShieldAlert
            : cat === 'Very Poor'
              ? AlertOctagon
              : Flame;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-semibold whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      }`}
      style={{backgroundColor: bg, color: fg}}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{category}</span>
    </span>
  );
}
