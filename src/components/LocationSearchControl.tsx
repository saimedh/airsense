import {Globe, Loader2, LocateFixed, MapPin, Search, X} from 'lucide-react';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {apiClient, type GpsReverseResponse, type LocationSearchItem} from '../api/client';
import {useGeolocation} from '../hooks/useGeolocation';
import {displayLocalityName} from '../lib/aqi';

interface LocationSearchControlProps {
  locality: string;
  onSelectLocation: (locationToken: string, displayLabel?: string) => void;
  onGpsResolved?: (gps: GpsReverseResponse, accuracyM: number) => void;
  placeholder?: string;
  compact?: boolean;
  showSubmitButton?: boolean;
  className?: string;
}

export function LocationSearchControl({
  locality,
  onSelectLocation,
  onGpsResolved,
  placeholder = 'Search any city, locality, or coordinates…',
  compact = false,
  showSubmitButton = false,
  className = '',
}: LocationSearchControlProps) {
  const [input, setInput] = useState<string>(() => displayLocalityName(locality));
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<LocationSearchItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [gpsResolving, setGpsResolving] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const {requestGps, isLocating, error: geoError} = useGeolocation();

  useEffect(() => {
    setInput(displayLocalityName(locality));
  }, [locality]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!open) return;
    const trimmed = input.trim();
    const timer = window.setTimeout(() => {
      setSearching(true);
      apiClient
        .searchLocations(trimmed)
        .then((res) => {
          setResults(res.results);
        })
        .catch(() => {
          setResults([]);
        })
        .finally(() => {
          setSearching(false);
        });
    }, trimmed.length === 0 ? 0 : 220);

    return () => window.clearTimeout(timer);
  }, [input, open]);

  const handleChooseItem = (item: LocationSearchItem) => {
    setOpen(false);
    setGpsError(null);
    const isHyderabadPreset = item.regionTag === 'Hyderabad';
    const token = isHyderabadPreset
      ? item.name
      : `gps:${item.lat.toFixed(4)},${item.lon.toFixed(4)}|${item.displayName}`;
    setInput(isHyderabadPreset ? item.name : item.displayName);
    onSelectLocation(token, isHyderabadPreset ? item.name : item.displayName);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setOpen(false);
    setGpsError(null);
    if (results.length > 0) {
      const exact = results.find(
        (r) =>
          r.name.toLowerCase() === trimmed.toLowerCase() ||
          r.displayName.toLowerCase() === trimmed.toLowerCase(),
      );
      if (exact) {
        handleChooseItem(exact);
        return;
      }
    }
    onSelectLocation(trimmed, trimmed);
  };

  const handleUseGps = async () => {
    setGpsError(null);
    setOpen(false);
    const pos = await requestGps();
    if (!pos) return;
    setGpsResolving(true);
    try {
      const resolved = await apiClient.reverseGeocodeGps(pos.lat, pos.lon);
      setInput(resolved.label);
      onSelectLocation(resolved.location_token, resolved.label);
      onGpsResolved?.(resolved, pos.accuracyM);
    } catch (err) {
      const fallbackToken = `gps:${pos.lat.toFixed(4)},${pos.lon.toFixed(4)}|GPS (${pos.lat.toFixed(3)}, ${pos.lon.toFixed(3)})`;
      setInput(`GPS (${pos.lat.toFixed(3)}, ${pos.lon.toFixed(3)})`);
      onSelectLocation(fallbackToken);
      setGpsError(
        err instanceof Error
          ? `Using raw GPS coordinates (${err.message}).`
          : 'Using raw GPS coordinates.',
      );
    } finally {
      setGpsResolving(false);
    }
  };

  const busyGps = isLocating || gpsResolving;
  const activeError = gpsError || geoError;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
        <div className="relative flex-1 min-w-0">
          <Search
            className="h-3.5 w-3.5 text-stone-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="text"
            value={input}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setInput(e.target.value);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder={placeholder}
            aria-label="Search any global city or locality"
            className={`w-full pl-8 pr-7 rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] text-stone-950 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500 ${
              compact ? 'py-1.5 text-xs' : 'py-2 text-xs'
            }`}
          />
          {input && (
            <button
              type="button"
              onClick={() => {
                setInput('');
                setOpen(true);
              }}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => void handleUseGps()}
          disabled={busyGps}
          title="Use current GPS location"
          className={`inline-flex items-center justify-center gap-1.5 rounded-sm border border-[#1E3A8A]/40 dark:border-blue-500/50 bg-[#1E3A8A]/5 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-300 hover:bg-[#1E3A8A] hover:text-white dark:hover:bg-blue-600 dark:hover:text-white font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
            compact ? 'px-2 py-1.5 text-xs' : 'px-3 py-2 text-xs'
          }`}
        >
          {busyGps ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <LocateFixed className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          {!compact && <span>{busyGps ? 'Locating…' : 'Use GPS'}</span>}
        </button>

        {showSubmitButton && (
          <button
            type="submit"
            className="px-3.5 py-2 rounded-sm bg-[#1E3A8A] dark:bg-blue-600 text-white text-xs font-semibold hover:bg-blue-950 dark:hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            Check
          </button>
        )}
      </form>

      {open && (
        <div
          role="listbox"
          aria-label="Location suggestions"
          className="absolute z-40 mt-1 w-full min-w-[240px] max-h-64 overflow-y-auto rounded-sm border border-stone-200 dark:border-neutral-700 bg-white dark:bg-[#141413] shadow-lg divide-y divide-stone-100 dark:divide-neutral-800"
        >
          <div className="px-3 py-1.5 bg-[#FAF9F6] dark:bg-[#0C0C0B] flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
            <span className="inline-flex items-center gap-1">
              <Globe className="h-3 w-3" aria-hidden="true" />
              <span>Global &amp; Local Grid</span>
            </span>
            {searching && <span>Searching…</span>}
          </div>

          {!searching && results.length === 0 && (
            <div className="px-3 py-3 text-xs text-stone-500 dark:text-stone-400">
              No matches yet. Press Enter to query &ldquo;{input.trim()}&rdquo; directly.
            </div>
          )}

          {results.map((item) => (
            <button
              key={`${item.displayName}-${item.lat}-${item.lon}`}
              type="button"
              role="option"
              onClick={() => handleChooseItem(item)}
              className="w-full px-3 py-2 text-left hover:bg-stone-100 dark:hover:bg-neutral-800 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0 flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-stone-950 dark:text-stone-100 truncate">
                    {item.name}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    {item.displayName}
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-mono text-stone-500 dark:text-stone-400 shrink-0">
                {item.regionTag}
              </span>
            </button>
          ))}
        </div>
      )}

      {activeError && (
        <p className="mt-1.5 text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
          {activeError}
        </p>
      )}
    </div>
  );
}
