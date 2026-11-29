import {GoogleGenAI, ThinkingLevel, Type} from '@google/genai';
import express, {type Request, type Response, type Router} from 'express';
import {
  cleanDisplayLocation,
  cpcbMetaFromAqi,
  formatIstHourLabel,
  istHourOf,
} from './airQualityMath.ts';
import {
  createRateLimiter,
  isSafeHttpUrl,
  safeParseJsonObject,
  sanitizeTextInput,
} from './security.ts';

const TEXT_MODEL = 'gemini-4-hydrogen';
const TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
]);
const ALLOWED_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

export interface LiveTelemetryContext {
  locality: string;
  aqi: number;
  category: string;
  pm25: number;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  as_of: string;
}

export interface ForecastContextPoint {
  target_ts: string;
  aqi: number;
  pm25_pred: number;
  category: string;
  wind_speed_kmh?: number | null;
  inversion_risk?: string;
}

export interface BestWindowContext {
  start_ist: string;
  end_ist: string;
  mean_aqi: number;
  mean_pm25: number;
  category: string;
}

export interface HistoryHourlyContext {
  ts_utc: string;
  pm25: number;
  aqi: number;
  category: string;
  color: string;
}

export interface HistoryDailyContext {
  date_ist: string;
  label: string;
  mean_aqi: number;
  min_aqi: number;
  max_aqi: number;
  mean_pm25: number;
  category: string;
}

export interface HistoryDiurnalContext {
  hour_ist: number;
  label: string;
  weekday_aqi: number | null;
  weekend_aqi: number | null;
}

export interface HistoryContext {
  locality: string;
  days: number;
  hourly: HistoryHourlyContext[];
  daily: HistoryDailyContext[];
  diurnal: HistoryDiurnalContext[];
  mean_aqi: number | null;
  min_aqi: number | null;
  max_aqi: number | null;
  sample_count: number;
}

export interface GeminiFeatureDeps {
  getLiveTelemetry: (location: string) => Promise<LiveTelemetryContext | null>;
  getForecastSummary: (location: string) => Promise<{
    points: ForecastContextPoint[];
    windows: BestWindowContext[];
  }>;
  getHistoryContext: (location: string, days?: number) => Promise<HistoryContext | null>;
}

export function createGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in server secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
  ]);
}

async function callWithRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = attempt === 1 ? 900 : 2100;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastErr;
}

function formatGeminiError(err: unknown): {status: number; message: string} {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('GEMINI_API_KEY is not configured')) {
    return {
      status: 503,
      message:
        'Gemini API key is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.',
    };
  }
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return {
      status: 503,
      message:
        'Gemini is experiencing a brief demand spike. Please click retry in a few seconds.',
    };
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message:
        'Gemini API rate limit or quota reached. Please wait a moment and retry, or check billing in Settings > Secrets.',
    };
  }
  if (msg.includes('403') || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Gemini API authentication failed. Please verify your API key in Settings > Secrets.',
    };
  }
  return {status: 502, message: `Gemini request failed: ${msg}`};
}

export function createGeminiFeaturesRouter(deps: GeminiFeatureDeps): Router {
  const router = express.Router();
  router.use(createRateLimiter({windowMs: 60_000, maxRequests: 30}));
  router.use(express.json({limit: '12mb'}));

  /**
   * 1. Multimodal Vision Inspector (gemini-4-hydrogen + structured JSON responseSchema)
   * Analyzes an uploaded sky/horizon photo, smog plume, or AQI meter screen
   * cross-referenced with live CPCB AQI telemetry for the active locality.
   */
  router.post('/vision-analyze', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      imageBase64?: string;
      mimeType?: string;
      location?: string;
      notes?: string;
    };

    const rawBase64 = String(body.imageBase64 || '').trim();
    const mimeType = String(body.mimeType || 'image/jpeg')
      .toLowerCase()
      .split(';')[0]
      .trim();
    const location = sanitizeTextInput(body.location || 'Gachibowli', 120) || 'Gachibowli';
    const notes = sanitizeTextInput(body.notes || '', 300);

    if (!rawBase64) {
      res.status(422).json({detail: 'An image is required for visual air quality analysis.'});
      return;
    }
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      res.status(422).json({detail: 'Supported image formats are JPEG, PNG, and WebP.'});
      return;
    }
    if (rawBase64.length > 10_500_000) {
      res.status(413).json({detail: 'Image exceeds maximum size (7.5 MB). Please upload a smaller photo.'});
      return;
    }

    try {
      const ai = createGeminiClient();
      const telemetry = await withTimeout(deps.getLiveTelemetry(location), 6000, null);
      const displayLoc = telemetry?.locality || cleanDisplayLocation(location);

      const telemetryText = telemetry
        ? `Live station telemetry for ${displayLoc} as of ${telemetry.as_of}: ` +
          `CPCB AQI ${telemetry.aqi} (${telemetry.category}), PM2.5 ${telemetry.pm25} µg/m³, ` +
          `PM10 ${telemetry.pm10 ?? 'N/A'} µg/m³, NO2 ${telemetry.no2 ?? 'N/A'} µg/m³, O3 ${telemetry.o3 ?? 'N/A'} µg/m³.`
        : `Active locality: ${displayLoc} (live station telemetry temporarily unavailable).`;

      const prompt =
        `Analyze this uploaded photo for atmospheric air quality, visibility, haze/smog density, ` +
        `visible emission sources (construction dust, smoke plume, traffic haze, inversion layer), ` +
        `or any digital air-quality monitor reading shown in the photo.\n` +
        `${telemetryText}\n` +
        (notes ? `User note: "${notes}"\n` : '') +
        `Cross-check what you visibly observe in the image against the live station telemetry above. ` +
        `Be concise, practical, and honest about visual uncertainty.`;

      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
                  data: rawBase64,
                },
              },
              {text: prompt},
            ],
          },
          config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              scene_type: {
                type: Type.STRING,
                description:
                  'One of: Sky & Horizon, AQI Monitor / Meter, Smoke / Dust Plume, Indoor Environment, Other',
              },
              visual_haze_level: {
                type: Type.STRING,
                description:
                  'One of: Clear, Light Haze, Moderate Smog, Dense Haze / Smoke, Not Applicable',
              },
              estimated_visibility_km: {
                type: Type.NUMBER,
                description: 'Estimated visual range in kilometers (0.5 to 25), or 0 if indoor/meter',
              },
              confidence: {
                type: Type.STRING,
                description: 'One of: High, Medium, Low',
              },
              detected_cues: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: '3 to 5 concise visual observations from the image',
              },
              telemetry_comparison: {
                type: Type.STRING,
                description:
                  '2-sentence comparison of visual cues against the live station CPCB AQI & PM2.5 reading',
              },
              summary: {
                type: Type.STRING,
                description: 'Concise 2-sentence editorial atmospheric assessment',
              },
              recommended_actions: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: '3 actionable protective steps for the next 2 to 4 hours',
              },
            },
            required: [
              'scene_type',
              'visual_haze_level',
              'estimated_visibility_km',
              'confidence',
              'detected_cues',
              'telemetry_comparison',
              'summary',
              'recommended_actions',
            ],
          },
        },
      }),
      );

      const parsed = safeParseJsonObject(response.text);
      res.json({
        analysis: parsed,
        telemetry,
        location: displayLoc,
        model: TEXT_MODEL,
        as_of: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  /**
   * 2. Live Pollution News & Event Radar (gemini-4-hydrogen + Google Search Grounding)
   * Searches real-time web news, weather advisories, smoke/fire events, and dust alerts.
   */
  router.post('/news-radar', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      location?: string;
      focus?: 'general' | 'advisories' | 'smoke_fire' | 'traffic_dust';
    };

    const location = sanitizeTextInput(body.location || 'Hyderabad', 120) || 'Hyderabad';
    const displayLoc = cleanDisplayLocation(location);
    const focus = body.focus || 'general';

    const focusLabel: Record<string, string> = {
      general: 'latest air quality news, smog trends, and AQI updates',
      advisories: 'official air quality health advisories, school/outdoor warnings, and weather inversions',
      smoke_fire: 'wildfire smoke, crop residue burning, industrial emissions, or fire haze alerts',
      traffic_dust: 'construction dust, road traffic emissions, and dust storm advisories',
    };

    try {
      const ai = createGeminiClient();
      const telemetry = await withTimeout(deps.getLiveTelemetry(location), 6000, null);
      const liveHint = telemetry
        ? `Current live reading: CPCB AQI ${telemetry.aqi} (${telemetry.category}), PM2.5 ${telemetry.pm25} µg/m³.`
        : '';

      const prompt =
        `Search the web for the most recent (today / this week) ${focusLabel[focus] || focusLabel.general} ` +
        `affecting ${displayLoc}. ${liveHint}\n` +
        `Write a crisp editorial briefing (under 240 words) organized with:\n` +
        `1. **Current Situation** (2-3 sentences synthesizing live news/events)\n` +
        `2. **Key Local Drivers** (3 concise bullet points)\n` +
        `3. **Practical Takeaway** (1-2 sentences for residents today)\n` +
        `Only state facts supported by your search results; if no major pollution incident is reported today, state that clearly.`;

      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: prompt,
          config: {
            tools: [{googleSearch: {}}],
            thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          },
        }),
      );

      const rawChunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const seenUris = new Set<string>();
      const sources: Array<{title: string; uri: string}> = [];

      for (const chunk of rawChunks) {
        const web = (chunk as {web?: {uri?: string; title?: string}}).web;
        if (web?.uri && isSafeHttpUrl(web.uri) && !seenUris.has(web.uri)) {
          seenUris.add(web.uri);
          sources.push({
            title: sanitizeTextInput(web.title || web.uri, 180),
            uri: web.uri,
          });
        }
      }

      res.json({
        location: displayLoc,
        focus,
        report_markdown: (response.text ?? 'No live web briefing returned.').trim(),
        sources,
        telemetry,
        model: TEXT_MODEL,
        as_of: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  /**
   * 3A. AI Daily Atmospheric Briefing (gemini-4-hydrogen Structured JSON)
   * Generates a tailored morning/midday/evening plan + spoken broadcast script
   * grounded in live AQI, 48h forecast points, and cleanest daylight windows.
   */
  router.post('/daily-briefing', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      location?: string;
      profile?: string;
      activity?: string;
    };

    const location = sanitizeTextInput(body.location || 'Gachibowli', 120) || 'Gachibowli';
    const profile = sanitizeTextInput(body.profile || 'general', 40) || 'general';
    const activity = sanitizeTextInput(body.activity || 'run', 40) || 'run';

    try {
      const ai = createGeminiClient();
      const [telemetry, forecastCtx] = await Promise.all([
        withTimeout(deps.getLiveTelemetry(location), 6000, null),
        withTimeout(deps.getForecastSummary(location), 7000, {points: [], windows: []}),
      ]);

      const displayLoc = telemetry?.locality || cleanDisplayLocation(location);
      const next24 = forecastCtx.points.slice(0, 24);
      const minAqi = next24.length > 0 ? Math.min(...next24.map((p) => p.aqi)) : telemetry?.aqi ?? 75;
      const maxAqi = next24.length > 0 ? Math.max(...next24.map((p) => p.aqi)) : telemetry?.aqi ?? 110;
      const topWindow = forecastCtx.windows[0];

      const dataSnapshot = [
        `Location: ${displayLoc}`,
        `Health Profile: ${profile} | Primary Activity: ${activity}`,
        telemetry
          ? `Live Reading (${telemetry.as_of}): AQI ${telemetry.aqi} (${telemetry.category}), PM2.5 ${telemetry.pm25} µg/m³, PM10 ${telemetry.pm10 ?? 'N/A'}, NO2 ${telemetry.no2 ?? 'N/A'}, O3 ${telemetry.o3 ?? 'N/A'}`
          : 'Live Reading: unavailable',
        `Next 24h Forecast Range: ${minAqi} to ${maxAqi} AQI`,
        topWindow
          ? `Cleanest 60-min Daylight Window: ${topWindow.start_ist}–${topWindow.end_ist} IST (mean AQI ${topWindow.mean_aqi}, PM2.5 ${topWindow.mean_pm25} µg/m³, ${topWindow.category})`
          : 'No daylight window computed',
        `Sample upcoming hours: ${next24
          .filter((_, idx) => idx % 4 === 0)
          .map(
            (p) =>
              `${p.target_ts.slice(11, 16)} UTC: AQI ${p.aqi} (${p.pm25_pred} µg/m³, wind ${p.wind_speed_kmh ?? 'N/A'} km/h, inv ${p.inversion_risk ?? 'N/A'})`,
          )
          .join('; ')}`,
      ].join('\n');

      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents:
            `Generate a personalized, telemetry-grounded Daily Air Quality Briefing based strictly on this live data:\n\n` +
            `${dataSnapshot}\n\n` +
            `Never invent numbers outside the provided snapshot. Write the audio_script as a smooth, natural 60–85 word spoken weather-radio bulletin (no bullet symbols or markdown).`,
          config: {
          thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              headline: {
                type: Type.STRING,
                description: 'Editorial headline (8–14 words)',
              },
              risk_verdict: {
                type: Type.STRING,
                description: 'One of: Low Risk, Moderate Caution, Elevated Risk, High Alert',
              },
              executive_summary: {
                type: Type.STRING,
                description: '2-3 sentence summary tailored to the user health profile and location',
              },
              time_blocks: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    period: {type: Type.STRING, description: 'e.g. Morning, Midday, Evening & Night'},
                    outlook: {type: Type.STRING, description: 'Concise air quality outlook'},
                    guidance: {type: Type.STRING, description: 'Actionable outdoor/indoor tip'},
                  },
                  required: ['period', 'outlook', 'guidance'],
                },
                description: 'Exactly 3 time blocks: Morning, Midday, Evening & Night',
              },
              indoor_and_gear: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description: '3 concise items covering ventilation, HEPA purifier, and mask/gear guidance',
              },
              audio_script: {
                type: Type.STRING,
                description:
                  'Natural spoken 60-85 word broadcast script reading the key AQI, best window, and advice',
              },
            },
            required: [
              'headline',
              'risk_verdict',
              'executive_summary',
              'time_blocks',
              'indoor_and_gear',
              'audio_script',
            ],
          },
        },
      }),
      );

      const briefing = safeParseJsonObject(response.text);
      res.json({
        briefing,
        telemetry,
        top_window: topWindow ?? null,
        location: displayLoc,
        profile,
        model: TEXT_MODEL,
        as_of: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  /**
   * 3B. Spoken Audio Broadcast (gemini-3.8-flash-lite-tts)
   * Synthesizes a unary WAV (24kHz mono 16-bit with RIFF header) spoken air briefing.
   */
  router.post('/briefing-audio', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {script?: string; voice?: string};
    const script = sanitizeTextInput(body.script || '', 1200, {allowNewlines: true});
    const voice = ALLOWED_VOICES.has(String(body.voice || '')) ? String(body.voice) : 'Kore';

    if (!script) {
      res.status(422).json({detail: 'A briefing script is required to synthesize audio.'});
      return;
    }

    try {
      const ai = createGeminiClient();
      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TTS_MODEL,
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: script,
                  speechMetadata: {
                    style: 'Clear, calm, authoritative atmospheric broadcast meteorologist',
                  },
                } as never,
              ],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {voiceName: voice},
              },
            },
          },
        }),
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({detail: 'Gemini TTS returned no audio payload.'});
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        voice,
        model: TTS_MODEL,
        as_of: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  /**
   * 4. Voice-to-Query Audio Transcription (gemini-3.5-transcribe)
   * Transcribes recorded user microphone audio into a clean air quality question.
   */
  router.post('/transcribe', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {audioBase64?: string; mimeType?: string};
    const rawBase64 = String(body.audioBase64 || '').trim();
    const mimeType = String(body.mimeType || 'audio/webm')
      .toLowerCase()
      .split(';')[0]
      .trim();

    if (!rawBase64) {
      res.status(422).json({detail: 'Recorded audio payload is required.'});
      return;
    }
    if (!ALLOWED_AUDIO_MIMES.has(mimeType)) {
      res.status(422).json({detail: `Unsupported audio format (${mimeType}).`});
      return;
    }
    if (rawBase64.length > 8_000_000) {
      res.status(413).json({detail: 'Audio recording is too long. Keep voice questions under 30 seconds.'});
      return;
    }

    try {
      const ai = createGeminiClient();
      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TRANSCRIBE_MODEL,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: rawBase64,
                },
              },
              {
                text: 'Transcribe this spoken air quality question cleanly into plain text without commentary or quotes.',
              },
            ],
          },
        }),
      );

      const transcript = (response.text ?? '').trim();
      if (!transcript) {
        res.status(422).json({detail: 'No speech was detected in the recording. Please try again.'});
        return;
      }

      res.json({
        transcript,
        model: TRANSCRIBE_MODEL,
        as_of: new Date().toISOString(),
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  /**
   * 5. Historic Pattern Analysis & 24-Hour Predictive Forecast (gemini-4-hydrogen)
   * Analyzes multi-day historic hourly observations, diurnal curves, and live meteorology
   * to generate a 24-hour predictive trajectory with uncertainty bounds and pattern drivers.
   */
  router.post('/predictive-forecast', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {location?: string; historyDays?: number};
    const location = sanitizeTextInput(body.location || 'Gachibowli', 120) || 'Gachibowli';
    const rawDays = Number(body.historyDays ?? 7);
    const historyDays = Number.isFinite(rawDays)
      ? Math.max(3, Math.min(14, Math.round(rawDays)))
      : 7;

    try {
      const ai = createGeminiClient();
      const [historyCtx, telemetry, forecastCtx] = await Promise.all([
        withTimeout(deps.getHistoryContext(location, historyDays), 7000, null),
        withTimeout(deps.getLiveTelemetry(location), 6000, null),
        withTimeout(deps.getForecastSummary(location), 7000, {points: [], windows: []}),
      ]);

      const displayLoc =
        historyCtx?.locality || telemetry?.locality || cleanDisplayLocation(location);

      const observed24 = (historyCtx?.hourly ?? []).slice(-24);
      const diurnalMap = new Map<number, number>();
      for (const d of historyCtx?.diurnal ?? []) {
        const vals = [d.weekday_aqi, d.weekend_aqi].filter(
          (v): v is number => typeof v === 'number' && Number.isFinite(v),
        );
        if (vals.length > 0) {
          diurnalMap.set(d.hour_ist, Math.round(vals.reduce((a, b) => a + b, 0) / vals.length));
        }
      }

      const nowMs = Date.now();
      const nextHourBaseMs = Math.ceil(nowMs / (3600 * 1000)) * 3600 * 1000;
      const upcomingSlots = Array.from({length: 24}, (_, idx) => {
        const targetIso = new Date(nextHourBaseMs + idx * 3600 * 1000).toISOString();
        const istHour = istHourOf(targetIso);
        const metPt = forecastCtx.points[idx];
        return {
          hour_offset: idx + 1,
          target_ts: targetIso,
          label_ist: formatIstHourLabel(targetIso),
          ist_hour: istHour,
          diurnal_baseline_aqi: diurnalMap.get(istHour) ?? historyCtx?.mean_aqi ?? telemetry?.aqi ?? null,
          wind_speed_kmh: metPt?.wind_speed_kmh ?? null,
          inversion_risk: metPt?.inversion_risk ?? 'low',
        };
      });

      const dailySummaryText =
        (historyCtx?.daily ?? [])
          .map(
            (d) =>
              `${d.label}: mean AQI ${d.mean_aqi} (range ${d.min_aqi}-${d.max_aqi}, PM2.5 ${d.mean_pm25} µg/m³)`,
          )
          .join('; ') || 'Daily summary unavailable';

      const recent24Text =
        observed24
          .filter((_, idx) => idx % 2 === 0 || idx === observed24.length - 1)
          .map((p) => `${formatIstHourLabel(p.ts_utc)} IST: AQI ${p.aqi} (PM2.5 ${p.pm25})`)
          .join('; ') || 'Recent 24h observations unavailable';

      const diurnalText =
        (historyCtx?.diurnal ?? [])
          .filter((_, idx) => idx % 3 === 0)
          .map(
            (d) =>
              `${d.label}: wd ${d.weekday_aqi ?? 'N/A'} / we ${d.weekend_aqi ?? 'N/A'}`,
          )
          .join('; ') || 'Diurnal profile unavailable';

      const upcomingMetText = upcomingSlots
        .filter((_, idx) => idx % 3 === 0)
        .map(
          (s) =>
            `+${s.hour_offset}h (${s.label_ist} IST): diurnal_base=${s.diurnal_baseline_aqi ?? 'N/A'}, wind=${s.wind_speed_kmh ?? 'N/A'} km/h, inversion=${s.inversion_risk}`,
        )
        .join('; ');

      const prompt = [
        `You are an atmospheric time-series analyst generating a calibrated 24-hour predictive air quality forecast for ${displayLoc}.`,
        `Analyze the real ${historyDays}-day historic telemetry, diurnal weekday/weekend cycle, past-24h observed trajectory, and upcoming dispersion meteorology below:`,
        '',
        telemetry
          ? `LIVE READING (${telemetry.as_of}): CPCB AQI ${telemetry.aqi} (${telemetry.category}), PM2.5 ${telemetry.pm25} µg/m³, PM10 ${telemetry.pm10 ?? 'N/A'}, NO2 ${telemetry.no2 ?? 'N/A'}, O3 ${telemetry.o3 ?? 'N/A'}.`
          : 'LIVE READING: unavailable (anchor from most recent observed hourly reading).',
        `HISTORIC ${historyDays}-DAY STATS: mean AQI ${historyCtx?.mean_aqi ?? 'N/A'}, min ${historyCtx?.min_aqi ?? 'N/A'}, max ${historyCtx?.max_aqi ?? 'N/A'} across ${historyCtx?.sample_count ?? 0} hourly samples.`,
        `DAILY PROGRESSION: ${dailySummaryText}.`,
        `PAST 24H OBSERVED (every 2h): ${recent24Text}.`,
        `HISTORIC DIURNAL SIGNATURE (weekday/weekend AQI): ${diurnalText}.`,
        `UPCOMING 24H METEOROLOGY & DIURNAL ANCHORS: ${upcomingMetText}.`,
        '',
        `Requirements:`,
        `- Produce EXACTLY 24 hourly forecast entries with hour_offset from 1 to 24.`,
        `- Start hour_offset=1 smoothly from the current live/last observed AQI & PM2.5 (no unrealistic jumps).`,
        `- Reflect realistic diurnal behavior (nocturnal/early-morning inversion spikes, afternoon boundary-layer dispersion dips, evening rush buildup) scaled to the locality's observed historic baseline and upcoming wind/inversion cues.`,
        `- Provide calibrated uncertainty bounds where lower_aqi <= predicted_aqi <= upper_aqi and the band widens slightly at longer horizons (+18h to +24h).`,
        `- Keep predicted_pm25 physically consistent with CPCB AQI (e.g. AQI 50 ≈ 30 µg/m³, AQI 100 ≈ 60 µg/m³, AQI 200 ≈ 90 µg/m³, AQI 300 ≈ 120 µg/m³).`,
      ].join('\n');

      const response = await callWithRetry(() =>
        ai.models.generateContent({
          model: TEXT_MODEL,
          contents: prompt,
          config: {
            thinkingConfig: {thinkingLevel: ThinkingLevel.LOW},
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: {
                  type: Type.STRING,
                  description: 'Concise 8-14 word editorial headline summarizing the 24h forecast trajectory',
                },
                trend_direction: {
                  type: Type.STRING,
                  description: 'One of: Improving, Stable, Worsening, Volatile',
                },
                confidence_level: {
                  type: Type.STRING,
                  description: 'One of: High, Medium, Low',
                },
                pattern_analysis: {
                  type: Type.STRING,
                  description:
                    '2-3 sentences diagnosing historic diurnal patterns, multi-day drift, and meteorological drivers for the next 24 hours',
                },
                peak_window: {
                  type: Type.OBJECT,
                  properties: {
                    hour_label: {type: Type.STRING, description: 'e.g. 07:00 IST or 22:00 IST'},
                    expected_aqi: {type: Type.NUMBER},
                    reason: {type: Type.STRING, description: '1 concise sentence'},
                  },
                  required: ['hour_label', 'expected_aqi', 'reason'],
                },
                cleanest_window: {
                  type: Type.OBJECT,
                  properties: {
                    hour_label: {type: Type.STRING, description: 'e.g. 14:00 IST'},
                    expected_aqi: {type: Type.NUMBER},
                    reason: {type: Type.STRING, description: '1 concise sentence'},
                  },
                  required: ['hour_label', 'expected_aqi', 'reason'],
                },
                key_drivers: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      factor: {type: Type.STRING, description: 'Short driver name'},
                      impact: {type: Type.STRING, description: 'One of: High, Medium, Low'},
                      detail: {type: Type.STRING, description: 'Concise 1-sentence physical explanation'},
                    },
                    required: ['factor', 'impact', 'detail'],
                  },
                  description: '3 to 4 key drivers derived from historic observations and meteorology',
                },
                hourly_forecast: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      hour_offset: {type: Type.INTEGER, description: '1 through 24'},
                      predicted_aqi: {type: Type.NUMBER},
                      lower_aqi: {type: Type.NUMBER},
                      upper_aqi: {type: Type.NUMBER},
                      predicted_pm25: {type: Type.NUMBER},
                      regime: {
                        type: Type.STRING,
                        description:
                          'Short atmospheric phase label e.g. Nocturnal Inversion, Morning Commute, Midday Dispersion, Evening Buildup',
                      },
                    },
                    required: [
                      'hour_offset',
                      'predicted_aqi',
                      'lower_aqi',
                      'upper_aqi',
                      'predicted_pm25',
                      'regime',
                    ],
                  },
                  description: 'Exactly 24 hourly predictions for hour_offset 1..24',
                },
              },
              required: [
                'headline',
                'trend_direction',
                'confidence_level',
                'pattern_analysis',
                'peak_window',
                'cleanest_window',
                'key_drivers',
                'hourly_forecast',
              ],
            },
          },
        }),
      );

      const rawParsed = safeParseJsonObject(response.text) as {
        headline?: string;
        trend_direction?: string;
        confidence_level?: string;
        pattern_analysis?: string;
        peak_window?: {hour_label?: string; expected_aqi?: number; reason?: string};
        cleanest_window?: {hour_label?: string; expected_aqi?: number; reason?: string};
        key_drivers?: Array<{factor?: string; impact?: string; detail?: string}>;
        hourly_forecast?: Array<{
          hour_offset?: number;
          predicted_aqi?: number;
          lower_aqi?: number;
          upper_aqi?: number;
          predicted_pm25?: number;
          regime?: string;
        }>;
      };

      const rawForecast = Array.isArray(rawParsed.hourly_forecast) ? rawParsed.hourly_forecast : [];
      const byOffset = new Map<number, (typeof rawForecast)[number]>();
      for (const item of rawForecast) {
        const off = Math.round(Number(item.hour_offset));
        if (off >= 1 && off <= 24) byOffset.set(off, item);
      }

      const fallbackBaseAqi = telemetry?.aqi ?? historyCtx?.mean_aqi ?? 85;
      const fallbackBasePm25 = telemetry?.pm25 ?? 45;

      const forecast24 = upcomingSlots.map((slot, idx) => {
        const item = byOffset.get(slot.hour_offset) ?? rawForecast[idx];
        const rawAqi = Number(item?.predicted_aqi);
        const predAqi = Number.isFinite(rawAqi)
          ? Math.max(10, Math.min(500, Math.round(rawAqi)))
          : Math.round(slot.diurnal_baseline_aqi ?? fallbackBaseAqi);

        const spread = Math.max(6, Math.round(predAqi * (0.07 + idx * 0.004)));
        const rawLow = Number(item?.lower_aqi);
        const rawHigh = Number(item?.upper_aqi);
        const lowerAqi = Number.isFinite(rawLow)
          ? Math.max(5, Math.min(predAqi, Math.round(rawLow)))
          : Math.max(5, predAqi - spread);
        const upperAqi = Number.isFinite(rawHigh)
          ? Math.min(500, Math.max(predAqi, Math.round(rawHigh)))
          : Math.min(500, predAqi + spread);

        const rawPm = Number(item?.predicted_pm25);
        const predPm25 = Number.isFinite(rawPm)
          ? Number(Math.max(2, Math.min(450, rawPm)).toFixed(1))
          : Number(Math.max(2, (predAqi / Math.max(fallbackBaseAqi, 1)) * fallbackBasePm25).toFixed(1));
        const pmRatio = predAqi > 0 ? predPm25 / predAqi : 0.55;
        const lowerPm25 = Number(Math.max(1, lowerAqi * pmRatio).toFixed(1));
        const upperPm25 = Number(Math.max(predPm25, upperAqi * pmRatio).toFixed(1));

        const cpcb = cpcbMetaFromAqi(predAqi);
        return {
          hour_offset: slot.hour_offset,
          target_ts: slot.target_ts,
          label_ist: slot.label_ist,
          predicted_aqi: predAqi,
          lower_aqi: lowerAqi,
          upper_aqi: upperAqi,
          predicted_pm25: predPm25,
          lower_pm25: lowerPm25,
          upper_pm25: upperPm25,
          diurnal_baseline_aqi: slot.diurnal_baseline_aqi,
          wind_speed_kmh: slot.wind_speed_kmh,
          inversion_risk: slot.inversion_risk,
          regime: String(item?.regime || 'Diurnal Transition').trim(),
          category: cpcb.category,
          color: cpcb.color,
        };
      });

      const observedFormatted = observed24.map((pt) => {
        const hr = istHourOf(pt.ts_utc);
        return {
          ts_utc: pt.ts_utc,
          label_ist: formatIstHourLabel(pt.ts_utc),
          aqi: pt.aqi,
          pm25: pt.pm25,
          diurnal_baseline_aqi: diurnalMap.get(hr) ?? null,
          category: pt.category,
          color: pt.color,
        };
      });

      const peakPt = forecast24.reduce(
        (best, cur) => (cur.predicted_aqi > best.predicted_aqi ? cur : best),
        forecast24[0],
      );
      const cleanPt = forecast24.reduce(
        (best, cur) => (cur.predicted_aqi < best.predicted_aqi ? cur : best),
        forecast24[0],
      );

      res.json({
        location: displayLoc,
        history_days: historyDays,
        model: TEXT_MODEL,
        as_of: new Date().toISOString(),
        telemetry,
        history_summary: {
          mean_aqi: historyCtx?.mean_aqi ?? null,
          min_aqi: historyCtx?.min_aqi ?? null,
          max_aqi: historyCtx?.max_aqi ?? null,
          sample_count: historyCtx?.sample_count ?? observedFormatted.length,
          daily: historyCtx?.daily ?? [],
        },
        observed_24h: observedFormatted,
        forecast_24h: forecast24,
        analysis: {
          headline:
            String(rawParsed.headline || '').trim() ||
            `24-hour trajectory projects ${peakPt.category.toLowerCase()} peak near ${peakPt.label_ist} IST`,
          trend_direction: String(rawParsed.trend_direction || 'Stable').trim(),
          confidence_level: String(rawParsed.confidence_level || 'Medium').trim(),
          pattern_analysis: String(rawParsed.pattern_analysis || '').trim(),
          peak_window: {
            hour_label: `${peakPt.label_ist} IST`,
            expected_aqi: peakPt.predicted_aqi,
            reason:
              String(rawParsed.peak_window?.reason || '').trim() ||
              `Peak buildup expected during ${peakPt.regime.toLowerCase()}.`,
          },
          cleanest_window: {
            hour_label: `${cleanPt.label_ist} IST`,
            expected_aqi: cleanPt.predicted_aqi,
            reason:
              String(rawParsed.cleanest_window?.reason || '').trim() ||
              `Strongest atmospheric mixing expected during ${cleanPt.regime.toLowerCase()}.`,
          },
          key_drivers: (rawParsed.key_drivers ?? [])
            .slice(0, 4)
            .map((d) => ({
              factor: String(d.factor || 'Diurnal Cycle').trim(),
              impact: String(d.impact || 'Medium').trim(),
              detail: String(d.detail || '').trim(),
            }))
            .filter((d) => d.detail.length > 0),
        },
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({detail: formatted.message});
    }
  });

  return router;
}
