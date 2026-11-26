import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {Trash2} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {apiClient} from '../api/client';
import {formatIstDateTime} from '../lib/aqi';
import {HYDERABAD_LOCALITIES} from '../styles/tokens';

const PRESET_THRESHOLDS = [
  {value: 100, label: '100 (Moderate)'},
  {value: 150, label: '150 (Elevated)'},
  {value: 200, label: '200 (Poor)'},
  {value: 300, label: '300 (Very Poor)'},
];

export function AlertsPage({defaultLocality}: {defaultLocality: string}) {
  const queryClient = useQueryClient();
  const [chatId, setChatId] = useState('');
  const [locality, setLocality] = useState(defaultLocality);
  const [threshold, setThreshold] = useState(150);
  const [formError, setFormError] = useState<string | null>(null);

  const subsQuery = useQuery({
    queryKey: ['subscriptions'],
    queryFn: () => apiClient.listSubscriptions(),
  });

  const createMutation = useMutation({
    mutationFn: apiClient.createSubscription,
    onSuccess: () => {
      setFormError(null);
      setChatId('');
      void queryClient.invalidateQueries({queryKey: ['subscriptions']});
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : 'Failed to create subscription.');
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({id, active}: {id: number; active: boolean}) =>
      apiClient.toggleSubscription(id, active),
    onSuccess: () => void queryClient.invalidateQueries({queryKey: ['subscriptions']}),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => apiClient.deleteSubscription(id),
    onSuccess: () => void queryClient.invalidateQueries({queryKey: ['subscriptions']}),
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!chatId.trim()) {
      setFormError('Enter your Telegram numeric chat ID (get it from @userinfobot or /start).');
      return;
    }
    createMutation.mutate({chat_id: chatId.trim(), locality, threshold});
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100">
          Telegram Air Quality Alerts
        </h1>
        <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
          Receive automated Telegram notifications (with 12-hour cooldown) when forecasted or live AQI
          exceeds your threshold
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-4 self-start"
        >
          <h2 className="font-display text-base font-medium text-stone-950 dark:text-stone-100">
            New Alert Subscription
          </h2>

          <div>
            <label
              htmlFor="alert-chat-id"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Telegram Chat ID
            </label>
            <input
              id="alert-chat-id"
              type="text"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              placeholder="e.g. 987654321"
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 py-2 text-sm font-mono text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
            />
            <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
              Message the AirSense Telegram bot with <code className="font-mono">/start</code> or{' '}
              <code className="font-mono">/subscribe Gachibowli 150</code>.
            </p>
          </div>

          <div>
            <label
              htmlFor="alert-locality"
              className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
            >
              Hyderabad Locality
            </label>
            <select
              id="alert-locality"
              value={locality}
              onChange={(e) => setLocality(e.target.value)}
              className="w-full rounded-sm border border-stone-300 dark:border-neutral-700 bg-[#FAF9F6] dark:bg-[#0C0C0B] px-3 py-2 text-sm text-stone-950 dark:text-stone-100 focus:outline-none focus:ring-2 focus:ring-[#1E3A8A] dark:focus:ring-blue-500"
            >
              {HYDERABAD_LOCALITIES.map((loc) => (
                <option key={loc.slug} value={loc.name}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-medium text-stone-700 dark:text-stone-300">
              <label htmlFor="alert-threshold">CPCB AQI Threshold</label>
              <span className="font-mono tabular-nums font-semibold text-[#1E3A8A] dark:text-blue-400">
                {threshold} AQI
              </span>
            </div>
            <input
              id="alert-threshold"
              type="range"
              min={50}
              max={400}
              step={10}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              className="w-full accent-[#1E3A8A] dark:accent-blue-500"
            />
            <div className="grid grid-cols-2 gap-1.5">
              {PRESET_THRESHOLDS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  onClick={() => setThreshold(p.value)}
                  className={`px-2.5 py-1.5 rounded-sm border text-xs font-medium transition-colors ${
                    threshold === p.value
                      ? 'border-[#1E3A8A] dark:border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-[#1E3A8A] dark:text-blue-200'
                      : 'border-stone-200 dark:border-neutral-700 text-stone-600 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-neutral-800'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {formError && <div className="text-xs text-rose-600 dark:text-rose-400">{formError}</div>}

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="w-full py-2.5 px-4 rounded-sm bg-[#1E3A8A] hover:bg-blue-950 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {createMutation.isPending ? 'Saving...' : 'Create Alert Subscription'}
          </button>
        </form>

        <section className="lg:col-span-7 rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-medium text-stone-950 dark:text-stone-100">
              Active Subscriptions
            </h2>
            <span className="text-xs text-stone-500 dark:text-stone-400 font-mono tabular-nums">
              {subsQuery.data?.subscriptions.length ?? 0} total
            </span>
          </div>

          {subsQuery.isLoading && (
            <div className="space-y-2 animate-pulse">
              <div className="h-12 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
              <div className="h-12 bg-stone-100 dark:bg-neutral-800 rounded-sm" />
            </div>
          )}

          {!subsQuery.isLoading && (subsQuery.data?.subscriptions.length ?? 0) === 0 && (
            <div className="py-10 text-center text-sm text-stone-500 dark:text-stone-400">
              No alert subscriptions configured yet. Add a Telegram chat ID on the left to begin.
            </div>
          )}

          {subsQuery.data && subsQuery.data.subscriptions.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-neutral-800 text-xs text-stone-500 dark:text-stone-400">
                    <th className="py-2 pr-3 font-medium">Locality</th>
                    <th className="py-2 px-3 font-medium">Chat ID</th>
                    <th className="py-2 px-3 font-medium text-right">Threshold</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 pl-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-neutral-800">
                  {subsQuery.data.subscriptions.map((sub) => (
                    <tr key={sub.id} className="h-11">
                      <td className="py-2 pr-3 font-medium text-stone-950 dark:text-stone-100">
                        <div>{sub.locality}</div>
                        <div className="text-[11px] text-stone-500 dark:text-stone-400 font-mono tabular-nums">
                          {formatIstDateTime(sub.created_at)}
                        </div>
                      </td>
                      <td className="py-2 px-3 font-mono tabular-nums text-xs text-stone-600 dark:text-stone-300">
                        {sub.chat_id}
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold">
                        &gt; {sub.threshold}
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() =>
                            toggleMutation.mutate({id: sub.id, active: !sub.active})
                          }
                          className={`px-2.5 py-1 rounded-sm text-xs font-medium transition-colors ${
                            sub.active
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-stone-100 dark:bg-neutral-800 text-stone-600 dark:text-stone-400'
                          }`}
                        >
                          {sub.active ? 'Active' : 'Paused'}
                        </button>
                      </td>
                      <td className="py-2 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => deleteMutation.mutate(sub.id)}
                          aria-label={`Delete alert for ${sub.locality}`}
                          className="p-1.5 rounded-sm text-stone-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
