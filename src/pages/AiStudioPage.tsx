import {useMutation} from '@tanstack/react-query';
import {
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe,
  Headphones,
  Loader2,
  Newspaper,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState, type ChangeEvent} from 'react';
import {
  apiClient,
  type AiAudioResponse,
  type AiDailyBriefingResponse,
  type AiNewsFocus,
  type AiNewsRadarResponse,
  type AiVisionResponse,
  type GeminiTtsVoice,
} from '../api/client';
import {AqiBadge} from '../components/AqiBadge';
import {displayLocalityName, formatIstDateTime} from '../lib/aqi';
import {
  ACTIVITIES,
  HEALTH_PROFILES,
  type ActivityId,
  type HealthProfileId,
} from '../styles/tokens';

interface AiStudioPageProps {
  locality: string;
  profile: HealthProfileId;
  onChangeProfile: (p: HealthProfileId) => void;
}

type StudioTab = 'briefing' | 'vision' | 'radar';

const NEWS_FOCUS_OPTIONS: ReadonlyArray<{id: AiNewsFocus; label: string}> = [
  {id: 'general', label: 'General Air Quality'},
  {id: 'advisories', label: 'Health Advisories'},
  {id: 'smoke_fire', label: 'Smoke & Fires'},
  {id: 'traffic_dust', label: 'Dust & Traffic'},
];

const TTS_VOICES: ReadonlyArray<{id: GeminiTtsVoice; label: string}> = [
  {id: 'Kore', label: 'Kore (Crisp Anchor)'},
  {id: 'Zephyr', label: 'Zephyr (Calm)'},
  {id: 'Puck', label: 'Puck (Upbeat)'},
  {id: 'Charon', label: 'Charon (Deep)'},
  {id: 'Fenrir', label: 'Fenrir (Bold)'},
];

function renderBriefingLines(markdown: string) {
  return markdown.split('\n').map((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return <div key={idx} className="h-2" />;
    const cleaned = line.replace(/^#+\s*/, '');
    const isBullet = /^[-*•]\s+/.test(cleaned);
    const bodyText = isBullet ? cleaned.replace(/^[-*•]\s+/, '') : cleaned;
    const parts = bodyText.split(/(\*\*[^*]+\*\*)/g);

    const renderedParts = parts.map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={pIdx} className="font-semibold text-stone-950 dark:text-stone-50">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <span key={pIdx}>{part}</span>;
    });

    if (isBullet) {
      return (
        <div key={idx} className="flex items-start gap-2 text-sm text-stone-700 dark:text-stone-300">
          <span className="mt-2 h-1.5 w-1.5 rounded-full bg-[#1E3A8A] dark:bg-blue-400 shrink-0" />
          <span className="leading-relaxed">{renderedParts}</span>
        </div>
      );
    }

    return (
      <p key={idx} className="text-sm leading-relaxed text-stone-700 dark:text-stone-300">
        {renderedParts}
      </p>
    );
  });
}

export function AiStudioPage({locality, profile, onChangeProfile}: AiStudioPageProps) {
  const [activeTool, setActiveTool] = useState<StudioTab>('briefing');
  const cleanLocality = displayLocalityName(locality);

  // 1. Daily Briefing + TTS Audio State
  const [activity, setActivity] = useState<ActivityId>('run');
  const [voice, setVoice] = useState<GeminiTtsVoice>('Kore');
  const [briefingData, setBriefingData] = useState<AiDailyBriefingResponse | null>(null);
  const [audioData, setAudioData] = useState<AiAudioResponse | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  // 2. Multimodal Sky & Haze Vision Inspector State
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [imageMime, setImageMime] = useState<string>('image/jpeg');
  const [photoNotes, setPhotoNotes] = useState<string>('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [visionData, setVisionData] = useState<AiVisionResponse | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 3. Google Search Grounded News Radar State
  const [newsFocus, setNewsFocus] = useState<AiNewsFocus>('general');
  const [newsData, setNewsData] = useState<AiNewsRadarResponse | null>(null);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  const briefingMutation = useMutation({
    mutationFn: () => apiClient.getDailyBriefing({location: locality, profile, activity}),
    onSuccess: (res) => {
      setBriefingData(res);
      setAudioData(null);
      if (audioUrl) {
        URL.revokeObjectURL(audioUrl);
        setAudioUrl(null);
      }
    },
  });

  const audioMutation = useMutation({
    mutationFn: (script: string) => apiClient.generateBriefingAudio({script, voice}),
    onSuccess: (res) => {
      setAudioData(res);
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      const binary = window.atob(res.audioBase64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new Blob([bytes], {type: res.mimeType || 'audio/wav'});
      setAudioUrl(URL.createObjectURL(blob));
    },
  });

  const visionMutation = useMutation({
    mutationFn: () => {
      if (!imageBase64) throw new Error('Select a sky, haze, or AQI meter photo first.');
      return apiClient.analyzeAirPhoto({
        imageBase64,
        mimeType: imageMime,
        location: locality,
        notes: photoNotes.trim() || undefined,
      });
    },
    onSuccess: (res) => {
      setVisionData(res);
    },
  });

  const newsMutation = useMutation({
    mutationFn: (focus: AiNewsFocus) => apiClient.getAirNewsRadar({location: locality, focus}),
    onSuccess: (res) => {
      setNewsData(res);
    },
  });

  const handleFileSelected = (e: ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Please choose a JPEG, PNG, or WebP image.');
      return;
    }
    if (file.size > 7 * 1024 * 1024) {
      setPhotoError('Photo must be under 7 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) {
        setPhotoError('Unable to read image file.');
        return;
      }
      setImagePreview(dataUrl);
      setImageBase64(dataUrl.slice(commaIdx + 1));
      setImageMime(file.type || 'image/jpeg');
      setVisionData(null);
    };
    reader.readAsDataURL(file);
  };

  const clearPhoto = () => {
    setImagePreview(null);
    setImageBase64(null);
    setVisionData(null);
    setPhotoError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const activeProfileMeta = HEALTH_PROFILES.find((p) => p.id === profile) ?? HEALTH_PROFILES[0];

  return (
    <div className="space-y-6">
      {/* Editorial Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Multimodal Atmospheric Intelligence · {cleanLocality}</span>
          </div>
          <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100 mt-0.5">
            AI Air Quality Studio
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 max-w-2xl">
            Spoken daily air briefings, multimodal sky &amp; haze vision cross-checked with live
            CPCB readings, and web-grounded local pollution news radar.
          </p>
        </div>

        {/* Segmented Mode Switcher */}
        <div
          role="tablist"
          aria-label="AI Studio capabilities"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] self-start lg:self-auto"
        >
          {(
            [
              {id: 'briefing', label: 'Briefing & Audio', icon: Headphones},
              {id: 'vision', label: 'Sky & Haze Vision', icon: Camera},
              {id: 'radar', label: 'Live News Radar', icon: Newspaper},
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTool === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTool(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                    : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* PANEL 1: AI DAILY BRIEFING & SPOKEN AUDIO BROADCAST */}
      {activeTool === 'briefing' && (
        <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200 dark:border-neutral-800">
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Daily Atmospheric Briefing &amp; Spoken Broadcast
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Synthesizes live AQI, 48-hour forecast trends, and cleanest daylight hours for{' '}
                <strong className="text-stone-800 dark:text-stone-200">{cleanLocality}</strong> into
                a tailored daily schedule and spoken WAV audio dispatch.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                aria-label="Health profile"
                value={profile}
                onChange={(e) => onChangeProfile(e.target.value as HealthProfileId)}
                className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-2 text-xs font-medium text-stone-900 dark:text-stone-100"
              >
                {HEALTH_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Primary outdoor activity"
                value={activity}
                onChange={(e) => setActivity(e.target.value as ActivityId)}
                className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-2.5 py-2 text-xs font-medium text-stone-900 dark:text-stone-100"
              >
                {ACTIVITIES.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => briefingMutation.mutate()}
                disabled={briefingMutation.isPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
              >
                {briefingMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {briefingMutation.isPending ? 'Composing Briefing…' : 'Generate Daily Briefing'}
                </span>
              </button>
            </div>
          </div>

          {briefingMutation.error && (
            <div className="rounded-sm border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-800 dark:text-rose-200">
              {briefingMutation.error.message}
            </div>
          )}

          {!briefingData && !briefingMutation.isPending && (
            <div className="rounded-sm border border-dashed border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-8 text-center space-y-2">
              <Headphones className="h-6 w-6 mx-auto text-[#1E3A8A] dark:text-blue-400" />
              <div className="font-display text-base font-medium text-stone-950 dark:text-stone-100">
                Ready to prepare today&apos;s briefing for {cleanLocality}
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                Click <strong>Generate Daily Briefing</strong> to build a morning-to-night exposure
                plan for the <strong>{activeProfileMeta.label}</strong> profile, then listen to the
                synthesized audio bulletin.
              </p>
            </div>
          )}

          {briefingData && (
            <div className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono uppercase tracking-wider px-2 py-0.5 rounded-sm border border-[#1E3A8A]/30 bg-[#1E3A8A]/10 text-[#1E3A8A] dark:text-blue-300 font-semibold">
                      {briefingData.briefing.risk_verdict}
                    </span>
                    {briefingData.telemetry && (
                      <AqiBadge aqi={briefingData.telemetry.aqi} size="sm" />
                    )}
                    <span className="font-mono tabular-nums text-stone-500 dark:text-stone-400">
                      {briefingData.location} · {formatIstDateTime(briefingData.as_of)}
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-medium text-stone-950 dark:text-stone-50">
                    {briefingData.briefing.headline}
                  </h3>
                  <p className="text-sm leading-relaxed text-stone-700 dark:text-stone-300 max-w-3xl">
                    {briefingData.briefing.executive_summary}
                  </p>
                </div>

                {briefingData.top_window && (
                  <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-4 py-3 shrink-0 space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                      Cleanest Daylight Window
                    </div>
                    <div className="font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-100">
                      {briefingData.top_window.start_ist} – {briefingData.top_window.end_ist} IST
                    </div>
                    <div className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      Mean AQI {briefingData.top_window.mean_aqi} ·{' '}
                      {briefingData.top_window.mean_pm25.toFixed(1)} µg/m³
                    </div>
                  </div>
                )}
              </div>

              {/* Morning / Midday / Evening Timeline Grid */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {briefingData.briefing.time_blocks.map((block, idx) => (
                  <div
                    key={`${block.period}-${idx}`}
                    className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-4 space-y-2"
                  >
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400 font-semibold">
                      {block.period}
                    </div>
                    <div className="text-xs font-medium text-stone-900 dark:text-stone-100 leading-relaxed">
                      {block.outlook}
                    </div>
                    <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                      {block.guidance}
                    </p>
                  </div>
                ))}
              </div>

              {/* Indoor & Gear Guidance */}
              <div className="space-y-2">
                <div className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                  Ventilation, HEPA &amp; Protection Checklist
                </div>
                <ul className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {briefingData.briefing.indoor_and_gear.map((item, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2 rounded-sm border border-stone-200 dark:border-neutral-800 px-3 py-2.5 text-xs text-stone-700 dark:text-stone-300"
                    >
                      <CheckCircle2
                        className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Spoken Audio Broadcast Player */}
              <div className="rounded-sm border border-[#1E3A8A]/25 dark:border-blue-800/60 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Volume2
                      className="h-4 w-4 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                      aria-hidden="true"
                    />
                    <div>
                      <div className="text-xs font-semibold text-stone-950 dark:text-stone-100">
                        Spoken Audio Bulletin
                      </div>
                      <div className="text-[11px] text-stone-500 dark:text-stone-400">
                        Synthesize a crisp natural voice broadcast of this briefing
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Broadcast voice"
                      value={voice}
                      onChange={(e) => setVoice(e.target.value as GeminiTtsVoice)}
                      className="rounded-sm border border-stone-300 dark:border-neutral-700 bg-white dark:bg-[#141413] px-2.5 py-1.5 text-xs font-medium text-stone-900 dark:text-stone-100"
                    >
                      {TTS_VOICES.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>

                    <button
                      type="button"
                      onClick={() => audioMutation.mutate(briefingData.briefing.audio_script)}
                      disabled={audioMutation.isPending}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {audioMutation.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{audioMutation.isPending ? 'Synthesizing…' : 'Listen to Briefing'}</span>
                    </button>
                  </div>
                </div>

                {audioMutation.error && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">
                    {audioMutation.error.message}
                  </p>
                )}

                {audioUrl && audioData && (
                  <div className="pt-2 border-t border-stone-200 dark:border-neutral-800 space-y-2">
                    <audio controls src={audioUrl} autoPlay className="w-full h-9" />
                    <div className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                      Voice: {audioData.voice} · 24 kHz WAV broadcast
                    </div>
                  </div>
                )}

                <p className="text-xs italic text-stone-600 dark:text-stone-400 leading-relaxed">
                  &ldquo;{briefingData.briefing.audio_script}&rdquo;
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* PANEL 2: MULTIMODAL SKY & HAZE VISION INSPECTOR */}
      {activeTool === 'vision' && (
        <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5">
          <div className="pb-4 border-b border-stone-200 dark:border-neutral-800">
            <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
              Sky, Haze &amp; AQI Meter Vision Inspector
            </h2>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
              Upload a photo of the horizon, smog/dust plumes, or a handheld PM2.5 monitor screen.
              Multimodal vision estimates haze density and visibility, then cross-checks it against
              live sensor readings for <strong>{cleanLocality}</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5 space-y-4">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileSelected}
                className="hidden"
                id="vision-photo-input"
              />

              {imagePreview ? (
                <div className="relative rounded-sm border border-stone-200 dark:border-neutral-800 overflow-hidden bg-stone-950">
                  <img
                    src={imagePreview}
                    alt="Uploaded sky or air quality scene"
                    className="w-full max-h-72 object-contain mx-auto"
                  />
                  <button
                    type="button"
                    onClick={clearPhoto}
                    aria-label="Remove photo"
                    className="absolute top-2 right-2 p-1.5 rounded-sm bg-stone-950/80 text-white hover:bg-stone-900"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <label
                  htmlFor="vision-photo-input"
                  className="flex flex-col items-center justify-center gap-2.5 p-8 rounded-sm border border-dashed border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] hover:border-[#1E3A8A] dark:hover:border-blue-500 cursor-pointer transition-colors text-center"
                >
                  <Upload className="h-6 w-6 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                  <div className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                    Upload Sky, Smog, or Meter Photo
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400">
                    JPEG, PNG, or WebP up to 7 MB
                  </div>
                </label>
              )}

              <div>
                <label
                  htmlFor="vision-notes"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                >
                  Optional Context Note
                </label>
                <input
                  id="vision-notes"
                  type="text"
                  maxLength={200}
                  value={photoNotes}
                  onChange={(e) => setPhotoNotes(e.target.value)}
                  placeholder="e.g., Looking west toward Outer Ring Road at 7:30 AM"
                  className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 py-2 text-xs text-stone-950 dark:text-stone-100"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => visionMutation.mutate()}
                  disabled={!imageBase64 || visionMutation.isPending}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  {visionMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {visionMutation.isPending ? 'Inspecting Atmosphere…' : 'Analyze Photo'}
                  </span>
                </button>
                {imagePreview && (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-2.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-neutral-800"
                  >
                    Replace
                  </button>
                )}
              </div>

              {(photoError || visionMutation.error) && (
                <div className="rounded-sm border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-800 dark:text-rose-200">
                  {photoError || visionMutation.error?.message}
                </div>
              )}
            </div>

            <div className="lg:col-span-7">
              {!visionData && !visionMutation.isPending && (
                <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-8 text-center space-y-2">
                  <Camera className="h-6 w-6 mx-auto text-stone-400" aria-hidden="true" />
                  <div className="font-display text-base font-medium text-stone-900 dark:text-stone-100">
                    Visual Assessment Output
                  </div>
                  <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                    Upload an outdoor sky photo, nearby smoke/dust plume, or an indoor air monitor
                    display to receive structured haze classification and live sensor comparison.
                  </p>
                </div>
              )}

              {visionMutation.isPending && (
                <div className="rounded-sm border border-stone-200 dark:border-neutral-800 p-6 space-y-3 animate-pulse">
                  <div className="h-5 w-48 bg-stone-200 dark:bg-neutral-800 rounded-sm" />
                  <div className="h-16 w-full bg-stone-100 dark:bg-neutral-800 rounded-sm" />
                  <div className="h-24 w-full bg-stone-100 dark:bg-neutral-800 rounded-sm" />
                </div>
              )}

              {visionData && (
                <div className="space-y-4">
                  <dl className="grid grid-cols-2 sm:grid-cols-4 border border-stone-200 dark:border-neutral-800 rounded-sm divide-y sm:divide-y-0 sm:divide-x divide-stone-200 dark:divide-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B]">
                    <div className="px-3.5 py-3">
                      <dt className="text-[10px] font-mono uppercase text-stone-500">Haze Level</dt>
                      <dd className="mt-1 text-sm font-semibold text-stone-950 dark:text-stone-50">
                        {visionData.analysis.visual_haze_level}
                      </dd>
                    </div>
                    <div className="px-3.5 py-3">
                      <dt className="text-[10px] font-mono uppercase text-stone-500">
                        Est. Visibility
                      </dt>
                      <dd className="mt-1 font-mono tabular-nums text-sm font-semibold text-stone-950 dark:text-stone-50">
                        {visionData.analysis.estimated_visibility_km > 0
                          ? `~${visionData.analysis.estimated_visibility_km} km`
                          : 'N/A'}
                      </dd>
                    </div>
                    <div className="px-3.5 py-3">
                      <dt className="text-[10px] font-mono uppercase text-stone-500">Scene Type</dt>
                      <dd className="mt-1 text-xs font-medium text-stone-900 dark:text-stone-100">
                        {visionData.analysis.scene_type}
                      </dd>
                    </div>
                    <div className="px-3.5 py-3">
                      <dt className="text-[10px] font-mono uppercase text-stone-500">Confidence</dt>
                      <dd className="mt-1 font-mono text-sm font-semibold text-[#1E3A8A] dark:text-blue-400">
                        {visionData.analysis.confidence}
                      </dd>
                    </div>
                  </dl>

                  <div className="space-y-1.5">
                    <div className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                      Atmospheric Assessment
                    </div>
                    <p className="text-sm text-stone-800 dark:text-stone-200 leading-relaxed">
                      {visionData.analysis.summary}
                    </p>
                  </div>

                  <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
                        Live Sensor Cross-Check ({visionData.location})
                      </span>
                      {visionData.telemetry && (
                        <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
                          <span>AQI {visionData.telemetry.aqi}</span>
                          <AqiBadge aqi={visionData.telemetry.aqi} size="sm" />
                        </div>
                      )}
                    </div>
                    <p className="text-xs text-stone-700 dark:text-stone-300 leading-relaxed">
                      {visionData.analysis.telemetry_comparison}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                        Visual Cues Detected
                      </div>
                      <ul className="space-y-1.5 text-xs text-stone-700 dark:text-stone-300">
                        {visionData.analysis.detected_cues.map((cue, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#1E3A8A] dark:bg-blue-400 shrink-0" />
                            <span>{cue}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[11px] font-mono uppercase tracking-wider text-stone-500">
                        Recommended Next Steps
                      </div>
                      <ul className="space-y-1.5 text-xs text-stone-700 dark:text-stone-300">
                        {visionData.analysis.recommended_actions.map((act, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <CheckCircle2
                              className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <span>{act}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* PANEL 3: GOOGLE SEARCH GROUNDED POLLUTION NEWS & EVENT RADAR */}
      {activeTool === 'radar' && (
        <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 md:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-stone-200 dark:border-neutral-800">
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Live Pollution News &amp; Event Radar
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Searches the live web via Google Search grounding for real-time smoke plumes,
                weather inversions, construction dust alerts, and local air advisories around{' '}
                <strong>{cleanLocality}</strong>.
              </p>
            </div>

            <button
              type="button"
              onClick={() => newsMutation.mutate(newsFocus)}
              disabled={newsMutation.isPending}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold transition-colors whitespace-nowrap self-start lg:self-auto disabled:opacity-60"
            >
              {newsMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{newsMutation.isPending ? 'Scanning Live Web…' : 'Scan Live Web'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="News topic focus">
            {NEWS_FOCUS_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={newsFocus === opt.id}
                onClick={() => {
                  setNewsFocus(opt.id);
                  newsMutation.mutate(opt.id);
                }}
                disabled={newsMutation.isPending}
                className={`px-3 py-1.5 rounded-sm border text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-400 ${
                  newsFocus === opt.id
                    ? 'border-[#1E3A8A] dark:border-blue-500 bg-[#1E3A8A]/10 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-300'
                    : 'border-stone-200 dark:border-neutral-800 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {newsMutation.error && (
            <div
              role="alert"
              className="rounded-sm border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-3.5 text-xs text-rose-800 dark:text-rose-200"
            >
              {newsMutation.error.message}
            </div>
          )}

          {!newsData && !newsMutation.isPending && (
            <div className="rounded-sm border border-dashed border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-8 text-center space-y-2">
              <Newspaper className="h-6 w-6 mx-auto text-[#1E3A8A] dark:text-blue-400" />
              <div className="font-display text-base font-medium text-stone-950 dark:text-stone-100">
                Real-Time Web Intelligence for {cleanLocality}
              </div>
              <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto">
                Click <strong>Scan Live Web</strong> or select a topic above to check current
                pollution events, official bulletins, and cited news reports.
              </p>
            </div>
          )}

          {newsMutation.isPending && (
            <div className="space-y-3 animate-pulse">
              <div className="h-4 w-56 bg-stone-200 dark:bg-neutral-800 rounded-sm" />
              <div className="h-24 w-full bg-stone-100 dark:bg-neutral-800 rounded-sm" />
              <div className="h-16 w-full bg-stone-100 dark:bg-neutral-800 rounded-sm" />
            </div>
          )}

          {newsData && !newsMutation.isPending && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500 dark:text-stone-400 font-mono">
                <span>
                  Web-Grounded Dispatch · {newsData.location} · {formatIstDateTime(newsData.as_of)}
                </span>
                {newsData.telemetry && (
                  <div className="flex items-center gap-2">
                    <span>Live AQI {newsData.telemetry.aqi}</span>
                    <AqiBadge aqi={newsData.telemetry.aqi} size="sm" />
                  </div>
                )}
              </div>

              <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] p-5 space-y-2">
                {renderBriefingLines(newsData.report_markdown)}
              </div>

              {newsData.sources.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-stone-500 dark:text-stone-400">
                    Verified Web Sources ({newsData.sources.length})
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {newsData.sources
                      .filter((src) => /^https?:\/\//i.test(src.uri))
                      .map((src) => (
                        <a
                          key={src.uri}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-sm border border-stone-200 dark:border-neutral-800 hover:border-[#1E3A8A] dark:hover:border-blue-500 bg-white dark:bg-[#141413] text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E3A8A] dark:focus-visible:ring-blue-400"
                        >
                          <span className="font-medium text-stone-900 dark:text-stone-100 truncate">
                            {src.title}
                          </span>
                          <ExternalLink
                            className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
