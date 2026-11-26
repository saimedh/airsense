import {AlertTriangle, Send, Wrench} from 'lucide-react';
import {useEffect, useMemo, useRef, useState, type FormEvent} from 'react';
import {Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {streamChatSse, type ChatToolTrace} from '../api/client';
import {displayLocalityName, formatIstHour} from '../lib/aqi';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools?: ChatToolTrace[];
  warning?: string;
  error?: string;
}

const QUICK_PROMPTS = [
  'Safe to run in Gachibowli tomorrow 6am?',
  'Compare HITEC City vs Charminar air quality today',
  'My child has asthma, is Banjara Hills okay this evening?',
];

export function ChatPage({
  locality,
  initialPrompt,
  onConsumeInitialPrompt,
}: {
  locality: string;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
}) {
  const [sessionId] = useState(() => `web-${Math.random().toString(36).slice(2, 10)}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const sentInitialRef = useRef<string | null>(null);

  const cleanLoc = displayLocalityName(locality);
  const suggestions = useMemo(
    () => [
      `Safe to run in ${cleanLoc} tomorrow 6am?`,
      ...QUICK_PROMPTS.filter((p) => !p.includes(cleanLoc)).slice(0, 2),
    ],
    [cleanLoc],
  );

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };
    const assistantId = `a-${Date.now()}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      tools: [],
    };

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChatSse(
        {message: trimmed, session_id: sessionId},
        {
          onToolCall: (trace) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? {...m, tools: [...(m.tools ?? []), trace]} : m,
              ),
            );
          },
          onWarning: (warning) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? {...m, warning} : m)),
            );
          },
          onToken: (chunk) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? {...m, content: m.content + chunk} : m,
              ),
            );
          },
          onError: (errMsg) => {
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? {...m, error: errMsg} : m)),
            );
          },
          onDone: (reply) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId && !m.content ? {...m, content: reply} : m,
              ),
            );
          },
        },
        controller.signal,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reach assistant.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                error: msg,
                content:
                  m.content ||
                  'Could not complete assistant response. Check backend configuration or try again.',
              }
            : m,
        ),
      );
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  useEffect(() => {
    if (initialPrompt && sentInitialRef.current !== initialPrompt && !isStreaming) {
      sentInitialRef.current = initialPrompt;
      onConsumeInitialPrompt?.();
      void sendMessage(initialPrompt);
    }
  }, [initialPrompt, isStreaming]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  return (
    <div className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] flex flex-col h-[calc(100vh-11rem)] min-h-[520px]">
      <div className="px-5 py-4 border-b border-stone-200 dark:border-neutral-800 flex items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-medium tracking-tight text-stone-950 dark:text-stone-100">
            AirSense Assistant
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Every AQI figure, forecast window, and health recommendation is retrieved from live tools
          </p>
        </div>
        {isStreaming && (
          <button
            type="button"
            onClick={() => abortRef.current?.abort()}
            className="px-3 py-1.5 rounded-sm border border-stone-300 dark:border-neutral-700 text-xs font-medium text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-neutral-800"
          >
            Stop
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-5">
        {messages.length === 0 && (
          <div className="max-w-xl mx-auto py-10 space-y-4 text-center">
            <h2 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100">
              Ask about air quality anywhere in Hyderabad
            </h2>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Query current CPCB AQI, 48-hour PM2.5 forecasts, locality comparisons, or safe outdoor
              exercise timing.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              {suggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="px-3.5 py-2 rounded-sm border border-stone-200 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] text-xs font-medium text-stone-800 dark:text-stone-200 hover:border-[#1E3A8A] dark:hover:border-blue-500 transition-colors text-left"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
          >
            <div
              className={`max-w-2xl rounded-sm px-4 py-3 text-sm leading-relaxed ${
                msg.role === 'user'
                  ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                  : 'border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] text-stone-950 dark:text-stone-100'
              }`}
            >
              {msg.warning && (
                <div className="mb-2 flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300 font-medium">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{msg.warning}</span>
                </div>
              )}

              {msg.tools && msg.tools.length > 0 && (
                <div className="mb-2.5 pb-2 border-b border-stone-200 dark:border-neutral-800 space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-stone-500 dark:text-stone-400">
                    <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Tools executed:</span>
                    {msg.tools.map((t, idx) => (
                      <span key={`${t.tool}-${idx}`}>
                        {t.tool}
                        {t.duration_ms !== undefined ? ` (${t.duration_ms}ms)` : ''}
                        {idx < (msg.tools?.length ?? 0) - 1 ? ' · ' : ''}
                      </span>
                    ))}
                  </div>

                  {msg.tools.map((t, idx) =>
                    t.chart_points && t.chart_points.length > 0 ? (
                      <div key={`chart-${idx}`} className="h-36 w-full pt-1">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart
                            data={t.chart_points.map((pt) => ({
                              label: formatIstHour(pt.target_ts),
                              aqi: pt.aqi,
                            }))}
                          >
                            <XAxis
                              dataKey="label"
                              tick={{fontSize: 10, fill: '#78716C'}}
                              minTickGap={24}
                            />
                            <YAxis tick={{fontSize: 10, fill: '#78716C'}} width={32} />
                            <Tooltip />
                            <Area
                              type="monotone"
                              dataKey="aqi"
                              stroke="#1E3A8A"
                              fill="#1E3A8A"
                              fillOpacity={0.15}
                              strokeWidth={2}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    ) : null,
                  )}
                </div>
              )}

              <div className="whitespace-pre-wrap">
                {msg.content ||
                  (msg.role === 'assistant' && isStreaming ? 'Querying air quality tools...' : '')}
              </div>

              {msg.error && !msg.content.includes(msg.error) && (
                <div className="mt-2 text-xs text-rose-600 dark:text-rose-400">{msg.error}</div>
              )}
            </div>
          </div>
        ))}
      </div>

      <form
        onSubmit={handleSubmit}
        className="p-4 border-t border-stone-200 dark:border-neutral-800 flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask e.g. "Is it safe to run in ${cleanLoc} tomorrow 6am?"`}
          aria-label="Ask AirSense assistant"
          disabled={isStreaming}
          className="flex-1 rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3.5 py-2.5 text-sm text-stone-950 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
        />
        <button
          type="submit"
          disabled={isStreaming || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          <Send className="h-4 w-4" aria-hidden="true" />
          <span>Send</span>
        </button>
      </form>
    </div>
  );
}
