import {useQuery} from '@tanstack/react-query';
import type {User} from 'firebase/auth';
import {
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  Home,
  LogOut,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
  Users,
  Wind,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {apiClient, type StationSummary} from '../api/client';
import {AqiBadge} from '../components/AqiBadge';
import {
  buildGoogleCalendarUrl,
  downloadCleanWindowIcs,
  type CalendarRecurrence,
} from '../lib/calendarExport';
import {displayLocalityName, formatIstHour} from '../lib/aqi';
import {
  createHouseholdMember,
  deleteHouseholdMember,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeToHouseholdMembers,
  updateHouseholdMember,
  type HouseholdMemberDoc,
  type HouseholdMemberInput,
} from '../lib/firebase';
import {
  ACTIVITIES,
  HEALTH_PROFILES,
  HYDERABAD_LOCALITIES,
  type ActivityId,
  type HealthProfileId,
} from '../styles/tokens';

interface HouseholdPageProps {
  locality: string;
  onSelectLocalityForDashboard: (locality: string) => void;
}

const QUICK_TEMPLATES: ReadonlyArray<HouseholdMemberInput> = [
  {
    name: 'Aarav',
    roleLabel: 'Morning Runner',
    healthProfile: 'runner',
    locality: 'Gachibowli',
    activity: 'run',
    alertThreshold: 120,
  },
  {
    name: 'Meera',
    roleLabel: 'Child with Asthma',
    healthProfile: 'asthma',
    locality: 'Jubilee Hills',
    activity: 'kids',
    alertThreshold: 90,
  },
  {
    name: 'Nani',
    roleLabel: 'Elderly Parent (65+)',
    healthProfile: 'elderly',
    locality: 'Banjara Hills',
    activity: 'walk',
    alertThreshold: 100,
  },
];

const CADR_PRESETS = [
  {label: 'Compact Bedroom (220 m³/h)', cadr: 220},
  {label: 'Living Room (380 m³/h)', cadr: 380},
  {label: 'Large Hall (520 m³/h)', cadr: 520},
] as const;

function findStationForLocality(
  stations: StationSummary[],
  localityName: string,
): StationSummary | undefined {
  const needle = localityName.toLowerCase().trim();
  const exact = stations.find((s) => s.name.toLowerCase().includes(needle));
  if (exact) return exact;
  return stations[0];
}

export function HouseholdPage({locality, onSelectLocalityForDashboard}: HouseholdPageProps) {
  // Firebase Auth & Firestore Household state
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [members, setMembers] = useState<HouseholdMemberDoc[]>([]);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [savingMember, setSavingMember] = useState(false);
  const [formState, setFormState] = useState<HouseholdMemberInput>({
    name: '',
    roleLabel: '',
    healthProfile: 'general',
    locality,
    activity: 'walk',
    alertThreshold: 120,
  });

  // Indoor Air & HEPA CADR Calculator state
  const [roomAreaSqFt, setRoomAreaSqFt] = useState<number>(220);
  const [ceilingHeightFt, setCeilingHeightFt] = useState<number>(10);
  const [purifierCadr, setPurifierCadr] = useState<number>(320);
  const [targetIndoorPm25, setTargetIndoorPm25] = useState<number>(15);

  // Smart Calendar Sync Planner state
  const [calActivity, setCalActivity] = useState<ActivityId>('run');
  const [calDaylight, setCalDaylight] = useState<boolean>(true);
  const [calRecurrence, setCalRecurrence] = useState<CalendarRecurrence>('daily_5');
  const [calMemberName, setCalMemberName] = useState<string>('');
  const [icsFeedback, setIcsFeedback] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeAuth((u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!user) {
      setMembers([]);
      setMembersLoading(false);
      setMembersError(null);
      return;
    }
    setMembersLoading(true);
    setMembersError(null);
    const unsub = subscribeToHouseholdMembers(
      user.uid,
      (docs) => {
        setMembers(docs);
        setMembersLoading(false);
      },
      (err) => {
        setMembersError(err.message);
        setMembersLoading(false);
      },
    );
    return unsub;
  }, [user]);

  const stationsQuery = useQuery({
    queryKey: ['stations'],
    queryFn: () => apiClient.getStations(),
  });

  const aqiQuery = useQuery({
    queryKey: ['aqi', locality],
    queryFn: () => apiClient.getAqi(locality),
  });

  const forecastQuery = useQuery({
    queryKey: ['forecast', locality],
    queryFn: () => apiClient.getForecast(locality, 48),
  });

  const bestTimeQuery = useQuery({
    queryKey: ['best-time', locality, calActivity, calDaylight],
    queryFn: () => apiClient.getBestTime(locality, calActivity, calDaylight),
  });

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setAuthError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutUser();
      setFormOpen(false);
      setEditingId(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const openNewMemberForm = () => {
    setEditingId(null);
    setFormState({
      name: '',
      roleLabel: '',
      healthProfile: 'general',
      locality,
      activity: 'walk',
      alertThreshold: 120,
    });
    setFormOpen(true);
  };

  const openEditMemberForm = (m: HouseholdMemberDoc) => {
    setEditingId(m.id);
    setFormState({
      name: m.name,
      roleLabel: m.roleLabel,
      healthProfile: m.healthProfile,
      locality: m.locality,
      activity: m.activity,
      alertThreshold: m.alertThreshold,
    });
    setFormOpen(true);
  };

  const handleSubmitMember = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingMember(true);
    setMembersError(null);
    try {
      if (editingId) {
        await updateHouseholdMember(user, editingId, formState);
      } else {
        await createHouseholdMember(user, formState);
      }
      setFormOpen(false);
      setEditingId(null);
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Unable to save household member.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleQuickAddTemplate = async (template: HouseholdMemberInput) => {
    if (!user) return;
    setSavingMember(true);
    setMembersError(null);
    try {
      await createHouseholdMember(user, template);
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Unable to add profile.');
    } finally {
      setSavingMember(false);
    }
  };

  const handleDeleteMember = async (memberId: string) => {
    if (!user) return;
    setMembersError(null);
    try {
      await deleteHouseholdMember(user, memberId);
    } catch (err) {
      setMembersError(err instanceof Error ? err.message : 'Unable to delete member.');
    }
  };

  // Unified Daily Briefing calculation
  const householdBriefing = useMemo(() => {
    const stations = stationsQuery.data?.stations ?? [];
    return members.map((member) => {
      const st = findStationForLocality(stations, member.locality);
      const liveAqi = st?.latest_aqi ?? null;
      const exceeded = liveAqi !== null && liveAqi >= member.alertThreshold;
      const approaching =
        liveAqi !== null && !exceeded && liveAqi >= Math.round(member.alertThreshold * 0.82);
      const status: 'exceeded' | 'approaching' | 'safe' | 'unknown' =
        liveAqi === null
          ? 'unknown'
          : exceeded
            ? 'exceeded'
            : approaching
              ? 'approaching'
              : 'safe';
      const guidance =
        status === 'exceeded'
          ? `Above ${member.alertThreshold} AQI limit — shift ${member.activity} indoors or wear fitted N95.`
          : status === 'approaching'
            ? `Near ${member.alertThreshold} AQI alert threshold — keep outdoor session brief and monitor trend.`
            : status === 'safe'
              ? `Within personal ${member.alertThreshold} AQI limit — clear for scheduled ${member.activity}.`
              : 'Live station reading temporarily unavailable.';
      return {member, station: st, liveAqi, status, guidance};
    });
  }, [members, stationsQuery.data?.stations]);

  const exceededCount = householdBriefing.filter((b) => b.status === 'exceeded').length;

  // Indoor Air & Ventilation Advisor computation (next 24h)
  const ventilationPlan = useMemo(() => {
    const points = (forecastQuery.data?.points ?? []).slice(0, 24);
    const hours = points.map((pt) => {
      const pm25 = pt.pm25_pred;
      const o3 = pt.o3_pred ?? 45;
      const canOpen = pm25 <= 35 && o3 <= 100;
      return {
        ts: pt.target_ts,
        label: formatIstHour(pt.target_ts),
        pm25,
        o3,
        aqi: pt.aqi,
        canOpen,
      };
    });

    // Group contiguous open-window stretches
    const openWindows: Array<{start: string; end: string; hours: number; meanPm25: number}> = [];
    let i = 0;
    while (i < hours.length) {
      if (!hours[i].canOpen) {
        i += 1;
        continue;
      }
      let j = i;
      let sumPm = 0;
      while (j < hours.length && hours[j].canOpen) {
        sumPm += hours[j].pm25;
        j += 1;
      }
      openWindows.push({
        start: hours[i].label,
        end: hours[j - 1].label,
        hours: j - i,
        meanPm25: Math.round((sumPm / (j - i)) * 10) / 10,
      });
      i = j;
    }

    const currentPm25 = aqiQuery.data?.pm25 ?? hours[0]?.pm25 ?? 45;
    const currentO3 = aqiQuery.data?.o3 ?? hours[0]?.o3 ?? 45;
    const openNow = currentPm25 <= 35 && currentO3 <= 100;

    return {hours, openWindows, currentPm25, currentO3, openNow};
  }, [forecastQuery.data?.points, aqiQuery.data]);

  // HEPA CADR Run-Time physics model
  const hepaMetrics = useMemo(() => {
    const volumeM3 = Math.max(8, roomAreaSqFt * ceilingHeightFt * 0.0283168);
    const ach = Math.round((purifierCadr / volumeM3) * 10) / 10;
    const outdoorPm = ventilationPlan.currentPm25;
    // Unpurified closed-room baseline infiltration ~0.68 of outdoor PM2.5
    const startIndoorPm = Math.max(10, Math.round(outdoorPm * 0.68 * 10) / 10);
    // Steady-state equilibrium with closed windows (natural infiltration 0.35 ACH)
    const infiltrationAch = 0.35;
    const equilibriumPm = Math.round(((outdoorPm * infiltrationAch) / (infiltrationAch + Math.max(0.5, ach))) * 10) / 10;

    let minutesToTarget: number | null = 0;
    if (startIndoorPm <= targetIndoorPm25) {
      minutesToTarget = 0;
    } else if (equilibriumPm >= targetIndoorPm25) {
      minutesToTarget = null; // CADR too low to reach target with current outdoor level
    } else {
      const ratio = (targetIndoorPm25 - equilibriumPm) / (startIndoorPm - equilibriumPm);
      const totalAch = ach + infiltrationAch;
      minutesToTarget = Math.max(3, Math.ceil(-(60 / totalAch) * Math.log(Math.max(0.01, ratio))));
    }

    const fanMode =
      ach < 3.0
        ? 'Turbo / High (under-sized for room)'
        : startIndoorPm > 55
          ? 'High for clean-down, then Medium'
          : 'Medium / Sleep Mode';

    return {
      volumeM3: Math.round(volumeM3),
      ach,
      startIndoorPm,
      equilibriumPm,
      minutesToTarget,
      fanMode,
    };
  }, [roomAreaSqFt, ceilingHeightFt, purifierCadr, targetIndoorPm25, ventilationPlan.currentPm25]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
            Proactive Health &amp; Lifestyle Automation
          </div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100 mt-0.5">
            Household Briefing, Indoor Air &amp; Clean-Window Sync
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Tailored multi-member thresholds, cross-ventilation vs. HEPA schedules, and one-click
            calendar exports for {displayLocalityName(locality)}.
          </p>
        </div>
      </div>

      {/* SECTION 1: MULTI-MEMBER HOUSEHOLD PROFILES */}
      <section
        aria-label="Multi-Member Household Profiles"
        className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-stone-200 dark:border-neutral-800">
          <div className="flex items-start gap-3">
            <Users className="h-5 w-5 text-[#1E3A8A] dark:text-blue-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Multi-Member Household Profiles &amp; Daily Briefing
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Save separate family profiles (Runner, Child with Asthma, Elderly Parent) with
                private cloud sync and personal AQI thresholds.
              </p>
            </div>
          </div>

          {authReady && user && (
            <div className="flex items-center gap-2 self-start sm:self-center">
              <span className="text-xs font-mono text-stone-600 dark:text-stone-300 truncate max-w-[180px]">
                {user.displayName || user.email}
              </span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authBusy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {!authReady && (
          <div className="h-28 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
        )}

        {authReady && !user && (
          <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-xl">
              <div className="text-sm font-semibold text-stone-950 dark:text-stone-100">
                Sign in to manage your private household briefing
              </div>
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                Each profile is stored privately under your account in Cloud Firestore and evaluated
                against live Hyderabad monitoring stations every time you open AirSense.
              </p>
              {authError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 pt-1">{authError}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={authBusy}
              className="inline-flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] hover:bg-stone-50 dark:hover:bg-neutral-800 text-stone-900 dark:text-stone-100 text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45c-.28 1.48-1.12 2.74-2.38 3.58v2.98h3.85c2.25-2.07 3.57-5.12 3.57-8.59z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.85-2.98c-1.07.72-2.44 1.14-4.08 1.14-3.14 0-5.8-2.12-6.75-4.97H1.27v3.08C3.24 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.25 14.28A7.22 7.22 0 0 1 4.87 12c0-.79.14-1.56.38-2.28V6.64H1.27A11.99 11.99 0 0 0 0 12c0 1.94.46 3.77 1.27 5.36l3.98-3.08z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0 7.31 0 3.24 2.7 1.27 6.64l3.98 3.08c.95-2.85 3.61-4.97 6.75-4.97z"
                />
              </svg>
              <span>{authBusy ? 'Signing in…' : 'Sign in with Google'}</span>
            </button>
          </div>
        )}

        {authReady && user && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                  {members.length} Saved {members.length === 1 ? 'Profile' : 'Profiles'}
                </span>
                {members.length > 0 && (
                  <span
                    className={`font-mono tabular-nums ${
                      exceededCount > 0
                        ? 'text-rose-600 dark:text-rose-400 font-semibold'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {exceededCount > 0
                      ? `${exceededCount} above personal alert threshold`
                      : 'All members within safe threshold'}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {members.length === 0 &&
                  QUICK_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.roleLabel}
                      type="button"
                      disabled={savingMember}
                      onClick={() => void handleQuickAddTemplate(tpl)}
                      className="px-2.5 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      + {tpl.roleLabel}
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={openNewMemberForm}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Member</span>
                </button>
              </div>
            </div>

            {membersError && (
              <div className="rounded-sm border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300">
                {membersError}
              </div>
            )}

            {formOpen && (
              <form
                onSubmit={(e) => void handleSubmitMember(e)}
                className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-4 space-y-4"
              >
                <div className="text-xs font-mono uppercase tracking-wider text-stone-600 dark:text-stone-400">
                  {editingId ? 'Edit Household Member' : 'New Household Member'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      placeholder="e.g., Meera"
                      value={formState.name}
                      onChange={(e) => setFormState((s) => ({...s, name: e.target.value}))}
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Role / Label
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={60}
                      placeholder="e.g., Child with Asthma"
                      value={formState.roleLabel}
                      onChange={(e) => setFormState((s) => ({...s, roleLabel: e.target.value}))}
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Health Sensitivity
                    </label>
                    <select
                      value={formState.healthProfile}
                      onChange={(e) =>
                        setFormState((s) => ({
                          ...s,
                          healthProfile: e.target.value as HealthProfileId,
                        }))
                      }
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                    >
                      {HEALTH_PROFILES.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Daily Locality
                    </label>
                    <select
                      value={formState.locality}
                      onChange={(e) => setFormState((s) => ({...s, locality: e.target.value}))}
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                    >
                      {HYDERABAD_LOCALITIES.map((loc) => (
                        <option key={loc.slug} value={loc.name}>
                          {loc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Primary Outdoor Activity
                    </label>
                    <select
                      value={formState.activity}
                      onChange={(e) =>
                        setFormState((s) => ({...s, activity: e.target.value as ActivityId}))
                      }
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                    >
                      {ACTIVITIES.map((act) => (
                        <option key={act.id} value={act.id}>
                          {act.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Alert Threshold (AQI: 50–350)
                    </label>
                    <input
                      type="number"
                      min={50}
                      max={350}
                      step={5}
                      required
                      value={formState.alertThreshold}
                      onChange={(e) =>
                        setFormState((s) => ({...s, alertThreshold: Number(e.target.value)}))
                      }
                      className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-3 py-2 text-xs font-mono tabular-nums text-stone-950 dark:text-stone-100"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setFormOpen(false);
                      setEditingId(null);
                    }}
                    className="px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingMember}
                    className="px-4 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingMember ? 'Saving…' : editingId ? 'Save Changes' : 'Create Profile'}
                  </button>
                </div>
              </form>
            )}

            {membersLoading && (
              <div className="h-24 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
            )}

            {!membersLoading && householdBriefing.length === 0 && !formOpen && (
              <div className="py-6 text-center text-xs text-stone-500 dark:text-stone-400">
                No household profiles saved yet. Click one of the starter templates above or add a
                custom family member to build your unified daily briefing.
              </div>
            )}

            {!membersLoading && householdBriefing.length > 0 && (
              <div className="divide-y divide-stone-200 dark:divide-neutral-800 border-t border-stone-200 dark:border-neutral-800">
                {householdBriefing.map(({member, liveAqi, status, guidance}) => (
                  <div
                    key={member.id}
                    className="py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display font-medium text-base text-stone-950 dark:text-stone-100">
                          {member.name}
                        </span>
                        <span className="text-xs text-stone-500 dark:text-stone-400">
                          {member.roleLabel}
                        </span>
                        <span className="text-stone-300 dark:text-neutral-700">·</span>
                        <button
                          type="button"
                          onClick={() => onSelectLocalityForDashboard(member.locality)}
                          className="text-xs font-medium text-[#1E3A8A] dark:text-blue-400 hover:underline"
                        >
                          {member.locality}
                        </button>
                        <span className="text-xs font-mono tabular-nums text-stone-500 dark:text-stone-400">
                          Limit ≤ {member.alertThreshold} AQI
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-xs">
                        {status === 'exceeded' ? (
                          <ShieldAlert className="h-3.5 w-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        <span
                          className={
                            status === 'exceeded'
                              ? 'text-rose-700 dark:text-rose-300 font-medium'
                              : 'text-stone-600 dark:text-stone-300'
                          }
                        >
                          {guidance}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      {liveAqi !== null && (
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100">
                            {liveAqi} AQI
                          </span>
                          <AqiBadge aqi={liveAqi} size="sm" />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditMemberForm(member)}
                        aria-label={`Edit ${member.name}`}
                        className="p-1.5 rounded-sm border border-stone-200 dark:border-neutral-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMember(member.id)}
                        aria-label={`Delete ${member.name}`}
                        className="p-1.5 rounded-sm border border-stone-200 dark:border-neutral-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* SECTION 2: INDOOR AIR & VENTILATION ADVISOR + HEPA CADR CALCULATOR */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section
          aria-label="Indoor Air and Ventilation Advisor"
          className="lg:col-span-7 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5 flex flex-col justify-between"
        >
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Home className="h-5 w-5 text-[#1E3A8A] dark:text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                    Indoor Air &amp; Ventilation Advisor
                  </h2>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Combines outdoor PM2.5 &amp; O₃ for {displayLocalityName(locality)} to schedule
                    cross-ventilation vs. closed-window HEPA filtration.
                  </p>
                </div>
              </div>
            </div>

            <div
              className={`rounded-sm border p-4 ${
                ventilationPlan.openNow
                  ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/25'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/25'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-mono uppercase tracking-wider font-semibold text-stone-900 dark:text-stone-100">
                  {ventilationPlan.openNow
                    ? 'Current Recommendation: Open Windows for Cross-Ventilation'
                    : 'Current Recommendation: Keep Windows Closed & Run HEPA'}
                </div>
                <div className="text-xs font-mono tabular-nums text-stone-700 dark:text-stone-300">
                  PM2.5 {ventilationPlan.currentPm25.toFixed(1)} µg/m³ · O₃{' '}
                  {ventilationPlan.currentO3.toFixed(0)} µg/m³
                </div>
              </div>
              <p className="text-xs text-stone-700 dark:text-stone-300 mt-1.5">
                {ventilationPlan.openNow
                  ? 'Outdoor fine particulates (≤ 35 µg/m³) and ground-level ozone (≤ 100 µg/m³) are clean enough to flush indoor CO₂ safely.'
                  : 'Outdoor PM2.5 or ozone is elevated. Seal balcony/window gaps and circulate indoor air through a HEPA H13 filter.'}
              </p>
            </div>

            {/* 24-Hour Ventilation Strip */}
            {ventilationPlan.hours.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    Next 24h Hourly Window Guidance (IST)
                  </span>
                  <div className="flex items-center gap-3 text-[11px] text-stone-500 dark:text-stone-400">
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[1px] bg-emerald-600 inline-block" />
                      Open
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2.5 w-2.5 rounded-[1px] bg-amber-500 inline-block" />
                      Seal + HEPA
                    </span>
                  </div>
                </div>
                <div className="grid grid-cols-12 gap-1">
                  {ventilationPlan.hours.map((h) => (
                    <div
                      key={h.ts}
                      title={`${h.label} IST — PM2.5 ${h.pm25} µg/m³, O₃ ${Math.round(h.o3)} µg/m³ (${h.canOpen ? 'Open Windows' : 'Close + HEPA'})`}
                      className={`h-8 rounded-[2px] flex items-center justify-center text-[10px] font-mono tabular-nums text-white ${
                        h.canOpen ? 'bg-emerald-600/90' : 'bg-amber-600/85'
                      }`}
                    >
                      {h.label.slice(-5, -3)}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recommended Open-Window Blocks */}
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                Clean Cross-Ventilation Windows (Next 24h)
              </div>
              {ventilationPlan.openWindows.length > 0 ? (
                <div className="divide-y divide-stone-100 dark:divide-neutral-800 border-t border-stone-200 dark:border-neutral-800">
                  {ventilationPlan.openWindows.slice(0, 4).map((w, idx) => (
                    <div
                      key={`${w.start}-${idx}`}
                      className="py-2 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono tabular-nums font-semibold text-stone-900 dark:text-stone-100">
                        {w.start} – {w.end} IST
                      </span>
                      <span className="font-mono tabular-nums text-stone-600 dark:text-stone-400">
                        {w.hours}h · Avg {w.meanPm25} µg/m³ PM2.5
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-stone-600 dark:text-stone-400">
                  No hours in the next 24h fall below 35 µg/m³ PM2.5. Keep windows shut and rely on
                  HEPA filtration continuously.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* HEPA CADR RUN-TIME CALCULATOR */}
        <section
          aria-label="HEPA Purifier CADR Run-Time Calculator"
          className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-4"
        >
          <div className="flex items-start gap-2.5">
            <Wind className="h-5 w-5 text-[#1E3A8A] dark:text-blue-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                HEPA CADR Run-Time Calculator
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Estimates Air Changes/Hour (ACH) and clean-down time from current outdoor PM2.5.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="hepa-area"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                >
                  Room Area (sq ft)
                </label>
                <input
                  id="hepa-area"
                  type="number"
                  min={80}
                  max={1200}
                  step={10}
                  value={roomAreaSqFt}
                  onChange={(e) => setRoomAreaSqFt(Math.max(80, Number(e.target.value) || 80))}
                  className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-1.5 text-xs font-mono tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="hepa-ceiling"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                >
                  Ceiling Height (ft)
                </label>
                <input
                  id="hepa-ceiling"
                  type="number"
                  min={7}
                  max={16}
                  step={0.5}
                  value={ceilingHeightFt}
                  onChange={(e) => setCeilingHeightFt(Math.max(7, Number(e.target.value) || 10))}
                  className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-1.5 text-xs font-mono tabular-nums"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <label
                  htmlFor="hepa-cadr"
                  className="font-medium text-stone-700 dark:text-stone-300"
                >
                  Purifier CADR (m³/h)
                </label>
                <span className="font-mono tabular-nums font-semibold">{purifierCadr} m³/h</span>
              </div>
              <input
                id="hepa-cadr"
                type="range"
                min={100}
                max={650}
                step={10}
                value={purifierCadr}
                onChange={(e) => setPurifierCadr(Number(e.target.value))}
                className="w-full accent-[#1E3A8A]"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {CADR_PRESETS.map((p) => (
                  <button
                    key={p.cadr}
                    type="button"
                    onClick={() => setPurifierCadr(p.cadr)}
                    className={`px-2 py-1 rounded-sm text-[11px] border transition-colors ${
                      purifierCadr === p.cadr
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-stone-200 dark:border-neutral-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    {p.cadr} m³/h
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-stone-700 dark:text-stone-300">
                Target Indoor PM2.5
              </span>
              <div className="inline-flex gap-1">
                {[12, 15, 25].map((tgt) => (
                  <button
                    key={tgt}
                    type="button"
                    onClick={() => setTargetIndoorPm25(tgt)}
                    className={`px-2.5 py-1 rounded-sm text-xs font-mono tabular-nums border ${
                      targetIndoorPm25 === tgt
                        ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white'
                        : 'border-stone-200 dark:border-neutral-700 text-stone-700 dark:text-stone-300'
                    }`}
                  >
                    {tgt} µg/m³
                  </button>
                ))}
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-2 border-y border-stone-200 dark:border-neutral-800 divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
            <div className="px-3 py-3">
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Estimated Run-Time
              </dt>
              <dd className="font-mono tabular-nums text-2xl font-semibold text-stone-950 dark:text-stone-50 mt-0.5">
                {hepaMetrics.minutesToTarget === null
                  ? 'Continuous'
                  : hepaMetrics.minutesToTarget === 0
                    ? 'Already Clean'
                    : `${hepaMetrics.minutesToTarget} min`}
              </dd>
            </div>
            <div className="px-3 py-3">
              <dt className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Air Changes / Hr
              </dt>
              <dd className="font-mono tabular-nums text-2xl font-semibold text-stone-950 dark:text-stone-50 mt-0.5">
                {hepaMetrics.ach} ACH
              </dd>
            </div>
          </dl>

          <div className="space-y-1 text-xs text-stone-600 dark:text-stone-400 font-mono tabular-nums">
            <div>
              Volume: {hepaMetrics.volumeM3} m³ · Est. indoor start: {hepaMetrics.startIndoorPm}{' '}
              µg/m³ · Steady-state: {hepaMetrics.equilibriumPm} µg/m³
            </div>
            <div className="font-sans text-stone-700 dark:text-stone-300">
              Mode: <span className="font-semibold">{hepaMetrics.fanMode}</span>
            </div>
          </div>
        </section>
      </div>

      {/* SECTION 3: SMART CALENDAR SYNC FOR CLEANEST WINDOWS */}
      <section
        aria-label="Smart Calendar Sync for Cleanest Windows"
        className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <Calendar className="h-5 w-5 text-[#1E3A8A] dark:text-blue-400 mt-0.5 shrink-0" />
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Smart Calendar Sync for Cleanest 60-Minute Windows
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Export single or recurring clean-air blocks via standard RFC 5545{' '}
                <code className="font-mono">.ics</code> (Apple, Outlook, Google Calendar) or open a
                pre-filled Google Calendar event — no OAuth account linking required.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-4 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
              Activity
            </label>
            <select
              value={calActivity}
              onChange={(e) => setCalActivity(e.target.value as ActivityId)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-2.5 py-2 text-xs"
            >
              {ACTIVITIES.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
              Recurrence
            </label>
            <select
              value={calRecurrence}
              onChange={(e) => setCalRecurrence(e.target.value as CalendarRecurrence)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-2.5 py-2 text-xs"
            >
              <option value="once">One-time (60 min)</option>
              <option value="daily_5">Daily × 5 days</option>
              <option value="weekly_4">Weekly × 4 weeks</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
              For Member (Optional)
            </label>
            <input
              type="text"
              maxLength={40}
              placeholder={members[0]?.name || 'e.g., Aarav'}
              value={calMemberName}
              onChange={(e) => setCalMemberName(e.target.value)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-2.5 py-2 text-xs"
            />
          </div>

          <div className="flex items-end pb-1.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-stone-700 dark:text-stone-300 cursor-pointer">
              <input
                type="checkbox"
                checked={calDaylight}
                onChange={(e) => setCalDaylight(e.target.checked)}
                className="h-4 w-4 rounded-sm border-stone-300 text-[#1E3A8A]"
              />
              <span>Daylight only (06–19 IST)</span>
            </label>
          </div>
        </div>

        {icsFeedback && (
          <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
            {icsFeedback}
          </div>
        )}

        {bestTimeQuery.isLoading && (
          <div className="h-24 animate-pulse rounded-sm bg-stone-100 dark:bg-neutral-800" />
        )}

        {bestTimeQuery.data && bestTimeQuery.data.windows.length > 0 && (
          <div className="divide-y divide-stone-200 dark:divide-neutral-800 border-t border-stone-200 dark:border-neutral-800">
            {bestTimeQuery.data.windows.map((win, idx) => {
              const cleanLoc = displayLocalityName(locality);
              const eventInput = {
                locality: cleanLoc,
                activity: calActivity,
                window: win,
                recurrence: calRecurrence,
                memberName: calMemberName.trim() || undefined,
              };
              const gcalHref = buildGoogleCalendarUrl(eventInput);
              return (
                <div
                  key={`${win.start_ts}-${idx}`}
                  className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100">
                        {win.start_ist} – {win.end_ist} IST
                      </span>
                      <AqiBadge aqi={win.mean_aqi} size="sm" />
                    </div>
                    <div className="text-xs text-stone-600 dark:text-stone-400">
                      Window #{idx + 1} · {win.mean_aqi} AQI ({win.mean_pm25.toFixed(1)} µg/m³) ·{' '}
                      {win.verdict}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        downloadCleanWindowIcs(eventInput);
                        setIcsFeedback(
                          `Downloaded .ics invite for ${win.start_ist} IST (${cleanLoc}).`,
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Download .ics</span>
                    </button>

                    <a
                      href={gcalHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Google Calendar</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
