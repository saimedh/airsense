import {useState, type ReactNode} from 'react';
import {
  Activity,
  BarChart3,
  Bell,
  LayoutDashboard,
  Loader2,
  LocateFixed,
  MapPin,
  MessageSquare,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import {motion} from 'motion/react';
import {apiClient} from '../api/client';
import {useGeolocation} from '../hooks/useGeolocation';
import {displayLocalityName} from '../lib/aqi';
import {
  HEALTH_PROFILES,
  HYDERABAD_LOCALITIES,
  type HealthProfileId,
} from '../styles/tokens';
import {LocationSearchControl} from './LocationSearchControl';

export type NavTab =
  | 'dashboard'
  | 'report'
  | 'ai'
  | 'household'
  | 'map'
  | 'insights'
  | 'chat'
  | 'alerts';

const NAV_ITEMS: ReadonlyArray<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
}> = [
  {id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard},
  {id: 'report', label: 'Live Report', shortLabel: 'Report', icon: Activity},
  {id: 'ai', label: 'AI Studio', shortLabel: 'AI', icon: Sparkles},
  {id: 'household', label: 'Household & Indoor', shortLabel: 'Family', icon: Users},
  {id: 'map', label: 'Dispersion Map', shortLabel: 'Map', icon: MapPin},
  {id: 'insights', label: 'Simulator & Models', shortLabel: 'Simulate', icon: BarChart3},
  {id: 'chat', label: 'Ask AirSense', shortLabel: 'Chat', icon: MessageSquare},
  {id: 'alerts', label: 'Telegram Alerts', shortLabel: 'Alerts', icon: Bell},
];

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onBackToLanding?: () => void;
  locality: string;
  onSelectLocality: (loc: string) => void;
  profile: HealthProfileId;
  onSelectProfile: (profile: HealthProfileId) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenOnboarding: () => void;
  onRefresh: () => void;
  isRefreshing?: boolean;
  children: ReactNode;
}

export function Layout({
  activeTab,
  onSelectTab,
  onBackToLanding,
  locality,
  onSelectLocality,
  profile,
  onSelectProfile,
  theme,
  onToggleTheme,
  onOpenOnboarding,
  onRefresh,
  isRefreshing = false,
  children,
}: LayoutProps) {
  const currentTabMeta = NAV_ITEMS.find((n) => n.id === activeTab) ?? NAV_ITEMS[0];
  const cleanLocality = displayLocalityName(locality);
  const isHyderabadPreset = HYDERABAD_LOCALITIES.some(
    (l) => l.name.toLowerCase() === locality.toLowerCase(),
  );

  const {requestGps, isLocating, error: geoError} = useGeolocation();
  const [resolvingHeaderGps, setResolvingHeaderGps] = useState(false);

  const handleHeaderGps = async () => {
    const pos = await requestGps();
    if (!pos) return;
    setResolvingHeaderGps(true);
    try {
      const resolved = await apiClient.reverseGeocodeGps(pos.lat, pos.lon);
      onSelectLocality(resolved.location_token);
    } catch {
      onSelectLocality(
        `gps:${pos.lat.toFixed(4)},${pos.lon.toFixed(4)}|GPS (${pos.lat.toFixed(3)}, ${pos.lon.toFixed(3)})`,
      );
    } finally {
      setResolvingHeaderGps(false);
    }
  };

  const gpsBusy = isLocating || resolvingHeaderGps;

  return (
    <div className="min-h-screen flex bg-[#FAF9F6] dark:bg-[#0C0C0B] text-stone-950 dark:text-stone-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-4 focus:py-2 focus:rounded-sm focus:bg-[#1E3A8A] focus:text-white focus:text-xs focus:font-semibold focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#1E3A8A]"
      >
        Skip to main content
      </a>
      <div className="sr-only" role="status" aria-live="polite">
        {gpsBusy
          ? 'Locating your current GPS position.'
          : geoError
            ? `GPS notice: ${geoError}`
            : ''}
      </div>
      <aside className="hidden md:flex md:w-64 md:flex-col md:fixed md:inset-y-0 border-r border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413]">
        <div className="px-5 py-4 border-b border-stone-200 dark:border-neutral-800">
          <button
            type="button"
            onClick={() => (onBackToLanding ? onBackToLanding() : onSelectTab('dashboard'))}
            className="text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 dark:focus-visible:ring-blue-400 rounded-sm"
          >
            <div className="font-display italic text-xl font-semibold tracking-tight text-stone-950 dark:text-stone-50">
              AirSense
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Global &amp; Hyderabad Air Almanac
            </div>
          </button>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`relative w-full flex items-center gap-3 px-3 py-2.5 rounded-sm text-sm font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-900 dark:focus-visible:ring-blue-400 ${
                  active
                    ? 'text-white'
                    : 'text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="desktop-nav-active"
                    transition={{type: 'spring', stiffness: 420, damping: 34}}
                    className="absolute inset-0 rounded-sm bg-[#1E3A8A] dark:bg-blue-600"
                    aria-hidden="true"
                  />
                )}
                <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="relative z-10 truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-stone-200 dark:border-neutral-800 space-y-3">
          <div>
            <div className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1">
              Any Location / GPS
            </div>
            <LocationSearchControl
              compact
              locality={locality}
              onSelectLocation={(token) => onSelectLocality(token)}
              placeholder="City or coordinates…"
            />
          </div>

          <div>
            <label
              htmlFor="sidebar-locality"
              className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1"
            >
              Quick Hyderabad Zones
            </label>
            <select
              id="sidebar-locality"
              value={locality}
              onChange={(e) => onSelectLocality(e.target.value)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-blue-900 dark:focus:ring-blue-400"
            >
              {!isHyderabadPreset && <option value={locality}>{cleanLocality}</option>}
              {HYDERABAD_LOCALITIES.map((loc) => (
                <option key={loc.slug} value={loc.name}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="sidebar-profile"
              className="block text-xs font-medium text-stone-600 dark:text-stone-400 mb-1"
            >
              Health Profile
            </label>
            <select
              id="sidebar-profile"
              value={profile}
              onChange={(e) => onSelectProfile(e.target.value as HealthProfileId)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-2 text-xs font-medium text-stone-900 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-blue-900 dark:focus:ring-blue-400"
            >
              {HEALTH_PROFILES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenOnboarding}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Setup</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center p-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </aside>

      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        <header className="h-14 sticky top-0 z-20 border-b border-stone-200 dark:border-neutral-800 bg-[#FAF9F6]/95 dark:bg-[#0C0C0B]/95 backdrop-blur px-4 md:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <button
              type="button"
              onClick={() => (onBackToLanding ? onBackToLanding() : onSelectTab('dashboard'))}
              className="font-display italic font-semibold text-stone-950 dark:text-stone-100 md:hidden whitespace-nowrap"
            >
              AirSense
            </button>
            <span className="text-stone-400 md:hidden" aria-hidden="true">
              /
            </span>
            <span className="text-stone-500 dark:text-stone-400 hidden md:inline whitespace-nowrap">
              {isHyderabadPreset ? 'Hyderabad' : 'Global'}
            </span>
            <span className="text-stone-400 hidden md:inline" aria-hidden="true">
              /
            </span>
            <span className="font-medium text-stone-950 dark:text-stone-100 truncate">
              {cleanLocality}
            </span>
            <span className="text-stone-400" aria-hidden="true">
              /
            </span>
            <span className="text-stone-600 dark:text-stone-300 truncate">
              {currentTabMeta.label}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleHeaderGps()}
              disabled={gpsBusy}
              title={geoError ?? 'Check live air quality at your current GPS location'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[#1E3A8A]/40 dark:border-blue-500/50 bg-[#1E3A8A]/5 dark:bg-blue-950/40 text-xs font-medium text-[#1E3A8A] dark:text-blue-300 hover:bg-[#1E3A8A] hover:text-white dark:hover:bg-blue-600 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {gpsBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LocateFixed className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{gpsBusy ? 'Locating…' : 'Use GPS'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="md:hidden inline-flex items-center justify-center p-2 rounded-sm border border-stone-300 dark:border-neutral-700 text-stone-700 dark:text-stone-300"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Refresh</span>
            </button>
            {activeTab !== 'chat' && (
              <button
                type="button"
                onClick={() => onSelectTab('chat')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ask AirSense</span>
              </button>
            )}
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 max-w-[1200px] w-full mx-auto px-4 md:px-6 py-6 pb-20 md:pb-8 focus:outline-none"
        >
          {children}
        </main>
      </div>

      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 border-t border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] flex items-stretch overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className={`min-w-[58px] flex-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-900 dark:focus-visible:ring-blue-400 ${
                active
                  ? 'text-[#1E3A8A] dark:text-blue-400'
                  : 'text-stone-600 dark:text-stone-400'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
