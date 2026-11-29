import {useQuery} from '@tanstack/react-query';
import {useState} from 'react';
import {Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {API_BASE, apiClient} from '../api/client';
import {EpisodeSimulator} from '../components/EpisodeSimulator';
import {GeminiPredictiveForecast} from '../components/GeminiPredictiveForecast';
import {formatIstDateTime} from '../lib/aqi';

const PLOT_LABELS: Record<string, string> = {
  'rmse_vs_horizon.png': 'RMSE Across Horizons (Test Split)',
  'pred_vs_actual_1w.png': '1-Week Predicted vs Actual PM2.5 (24h)',
  'scatter.png': '24h Forecast vs Actual Scatter',
  'residuals_by_hour.png': 'Hourly Residuals by IST Time of Day',
  'shap_beeswarm.png': 'SHAP Feature Attribution Summary',
};

interface InsightsPageProps {
  locality: string;
}

export function InsightsPage({locality}: InsightsPageProps) {
  const insightsQuery = useQuery({
    queryKey: ['insights'],
    queryFn: () => apiClient.getInsights(),
  });
  const [selectedHorizon, setSelectedHorizon] = useState<string>('24');

  const metrics = insightsQuery.data?.metrics;
  const agentEval = insightsQuery.data?.agent_eval;
  const horizons = metrics?.horizons.map(String) ?? ['1', '6', '12', '24', '48'];
  const activeH = horizons.includes(selectedHorizon) ? selectedHorizon : horizons[0];
  const horizonModels = metrics?.metrics_by_horizon?.[activeH] ?? {};

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium tracking-tight text-stone-950 dark:text-stone-100">
          Predictive Forecast, Simulator &amp; Model Benchmarks
        </h1>
        {metrics ? (
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            {metrics.dataset_rows.toLocaleString()} training rows · {metrics.station_count} stations ·{' '}
            {metrics.split} · Trained {formatIstDateTime(metrics.trained_at_utc)}
          </p>
        ) : (
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Analyze historic patterns with Gemini 24-hour forecasting, simulate episodes, and inspect
            horizon accuracy
          </p>
        )}
      </div>

      <GeminiPredictiveForecast locality={locality} />

      <EpisodeSimulator locality={locality} />

      {insightsQuery.isLoading && (
        <div className="space-y-4 animate-pulse">
          <div className="h-64 rounded-sm bg-stone-100 dark:bg-neutral-800" />
          <div className="h-64 rounded-sm bg-stone-100 dark:bg-neutral-800" />
        </div>
      )}

      {insightsQuery.error && (
        <div className="rounded-sm border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-5 text-sm text-amber-900 dark:text-amber-200">
          {insightsQuery.error.message}
        </div>
      )}

      {metrics && (
        <>
          <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                  Test-Set Accuracy by Forecast Horizon
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Winner at {activeH}h:{' '}
                  <span className="font-semibold text-[#1E3A8A] dark:text-blue-400 uppercase">
                    {metrics.winners_by_horizon[activeH] ?? '—'}
                  </span>
                </p>
              </div>

              <div
                className="inline-flex items-center gap-1 p-1 rounded-sm border border-stone-200 dark:border-neutral-800 bg-[#FAF9F6] dark:bg-[#0C0C0B] self-start"
                role="group"
                aria-label="Forecast horizon selector"
              >
                {horizons.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setSelectedHorizon(h)}
                    className={`px-3 py-1.5 rounded-sm text-xs font-mono font-medium transition-colors ${
                      activeH === h
                        ? 'bg-[#1E3A8A] dark:bg-blue-600 text-white'
                        : 'text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white'
                    }`}
                  >
                    +{h}h
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-stone-200 dark:border-neutral-800 text-xs text-stone-500 dark:text-stone-400">
                    <th className="py-2 pr-3 font-medium">Model</th>
                    <th className="py-2 px-3 font-medium text-right">RMSE (µg/m³)</th>
                    <th className="py-2 px-3 font-medium text-right">MAE (µg/m³)</th>
                    <th className="py-2 px-3 font-medium text-right">R²</th>
                    <th className="py-2 px-3 font-medium text-right">vs Persistence</th>
                    <th className="py-2 px-3 font-medium text-right">CPCB Cat Acc</th>
                    <th className="py-2 pl-3 font-medium text-right">Spike RMSE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-neutral-800">
                  {Object.entries(horizonModels).map(([modelName, row]) => {
                    const isWinner = metrics.winners_by_horizon[activeH] === modelName;
                    return (
                      <tr key={modelName} className="h-10">
                        <td className="py-2 pr-3 font-medium text-stone-950 dark:text-stone-100 uppercase text-xs">
                          {modelName.replace('_', ' ')}
                          {isWinner ? ' (Selected)' : ''}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {row.rmse.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {row.mae.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {row.r2.toFixed(3)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {row.gain_vs_persistence_pct >= 0 ? '+' : ''}
                          {row.gain_vs_persistence_pct.toFixed(1)}%
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {(row.cpcb_category_accuracy * 100).toFixed(1)}%
                        </td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums">
                          {row.spike_day_rmse !== null ? row.spike_day_rmse.toFixed(2) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Top SHAP Feature Drivers (24h Horizon)
              </h2>
              <p className="text-sm text-stone-600 dark:text-stone-300 mt-1">
                {metrics.shap_interpretation}
              </p>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics.shap_top_drivers.slice(0, 10)}
                  layout="vertical"
                  margin={{top: 4, right: 24, left: 100, bottom: 4}}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#D6D3D1" strokeOpacity={0.35} />
                  <XAxis type="number" tick={{fontSize: 11, fill: '#78716C'}} />
                  <YAxis
                    type="category"
                    dataKey="feature"
                    tick={{fontSize: 11, fill: '#78716C'}}
                    width={96}
                  />
                  <Tooltip />
                  <Bar dataKey="mean_abs_shap" fill="#1E3A8A" radius={[0, 2, 2, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
              Diagnostic Evaluation Plots
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {metrics.plots.map((plotName) => (
                <figure
                  key={plotName}
                  className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-4 space-y-2"
                >
                  <img
                    src={`${API_BASE}/plots/${plotName}`}
                    alt={PLOT_LABELS[plotName] ?? plotName}
                    referrerPolicy="no-referrer"
                    className="w-full h-auto rounded-sm border border-stone-100 dark:border-neutral-800"
                  />
                  <figcaption className="font-display italic text-xs text-stone-600 dark:text-stone-400">
                    {PLOT_LABELS[plotName] ?? plotName}
                  </figcaption>
                </figure>
              ))}
            </div>
          </section>

          {agentEval && (
            <section className="rounded-sm border border-stone-200 dark:border-neutral-800 bg-white dark:bg-[#141413] p-5 space-y-2">
              <h2 className="font-display text-lg font-medium text-stone-950 dark:text-stone-100">
                Agent Grounding Evaluation ({agentEval.model})
              </h2>
              <div className="flex flex-wrap gap-6 text-sm text-stone-700 dark:text-stone-300 font-mono tabular-nums">
                <span>
                  Tool selection accuracy: {(agentEval.tool_selection_accuracy * 100).toFixed(1)}%
                </span>
                <span>
                  Parameter accuracy: {(agentEval.parameter_accuracy * 100).toFixed(1)}%
                </span>
                <span>Cases: {agentEval.total_questions}</span>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
