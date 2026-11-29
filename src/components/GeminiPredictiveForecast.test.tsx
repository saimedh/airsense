import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react';
import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest';
import {apiClient, type AiPredictiveForecastResponse} from '../api/client';
import {GeminiPredictiveForecast} from './GeminiPredictiveForecast';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildMockForecast(historyDays = 7): AiPredictiveForecastResponse {
  return {
    location: 'Gachibowli',
    history_days: historyDays,
    model: 'gemini-4-hydrogen',
    as_of: '2026-11-29T06:00:00.000Z',
    telemetry: {
      locality: 'Gachibowli',
      aqi: 74,
      category: 'Satisfactory',
      pm25: 44.2,
      pm10: 68,
      no2: 18,
      o3: 52,
      as_of: '2026-11-29T06:00:00.000Z',
    },
    history_summary: {
      mean_aqi: 78,
      min_aqi: 42,
      max_aqi: 128,
      sample_count: historyDays * 24,
      daily: [],
    },
    observed_24h: [
      {
        ts_utc: '2026-11-29T04:00:00.000Z',
        label_ist: '09:30',
        aqi: 76,
        pm25: 45.1,
        diurnal_baseline_aqi: 80,
        category: 'Satisfactory',
        color: '#65A30D',
      },
      {
        ts_utc: '2026-11-29T05:00:00.000Z',
        label_ist: '10:30',
        aqi: 74,
        pm25: 44.2,
        diurnal_baseline_aqi: 77,
        category: 'Satisfactory',
        color: '#65A30D',
      },
    ],
    forecast_24h: [
      {
        hour_offset: 1,
        target_ts: '2026-11-29T06:00:00.000Z',
        label_ist: '11:30',
        predicted_aqi: 68,
        lower_aqi: 60,
        upper_aqi: 76,
        predicted_pm25: 40.5,
        lower_pm25: 35.8,
        upper_pm25: 45.2,
        diurnal_baseline_aqi: 72,
        wind_speed_kmh: 11.4,
        inversion_risk: 'low',
        regime: 'Midday Dispersion',
        category: 'Satisfactory',
        color: '#65A30D',
      },
      {
        hour_offset: 2,
        target_ts: '2026-11-29T07:00:00.000Z',
        label_ist: '12:30',
        predicted_aqi: 118,
        lower_aqi: 105,
        upper_aqi: 132,
        predicted_pm25: 65.4,
        lower_pm25: 58.1,
        upper_pm25: 72.5,
        diurnal_baseline_aqi: 108,
        wind_speed_kmh: 5.2,
        inversion_risk: 'high',
        regime: 'Evening Buildup',
        category: 'Moderate',
        color: '#CA8A04',
      },
    ],
    analysis: {
      headline: 'Afternoon breeze clears haze before evening boundary-layer buildup',
      trend_direction: 'Improving',
      confidence_level: 'High',
      pattern_analysis:
        'Historic 7-day readings show consistent afternoon ventilation with brief late-evening PM2.5 peaks.',
      peak_window: {
        hour_label: '21:00 IST',
        expected_aqi: 118,
        reason: 'Calm drainage winds trap commuter particulates after sunset.',
      },
      cleanest_window: {
        hour_label: '14:00 IST',
        expected_aqi: 68,
        reason: 'Deep solar convective mixing disperses surface aerosols.',
      },
      key_drivers: [
        {
          factor: 'Boundary-Layer Dispersion',
          impact: 'High',
          detail: 'Midday wind speeds above 11 km/h clear morning haze quickly.',
        },
      ],
    },
  };
}

function renderWithClient(locality = 'Gachibowli') {
  const qc = new QueryClient({defaultOptions: {queries: {retry: false}}});
  return render(
    <QueryClientProvider client={qc}>
      <GeminiPredictiveForecast locality={locality} />
    </QueryClientProvider>,
  );
}

describe('GeminiPredictiveForecast', () => {
  it('renders 24h KPI metrics, headline, and drivers and updates lookback window', async () => {
    const spy = vi
      .spyOn(apiClient, 'getPredictiveForecast')
      .mockImplementation(async ({historyDays = 7}) => buildMockForecast(historyDays));

    renderWithClient('Gachibowli');

    await waitFor(() => {
      expect(
        screen.getByText('Afternoon breeze clears haze before evening boundary-layer buildup'),
      ).toBeTruthy();
    });

    expect(screen.getByText('118')).toBeTruthy();
    expect(screen.getByText('68')).toBeTruthy();
    expect(screen.getByText('Improving')).toBeTruthy();
    expect(screen.getByText('Boundary-Layer Dispersion')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', {name: '14d'}));
    await waitFor(() => {
      expect(spy).toHaveBeenCalledWith({location: 'Gachibowli', historyDays: 14});
    });

    const pmBtn = screen.getByRole('button', {name: 'PM2.5'});
    fireEvent.click(pmBtn);
    expect(pmBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('displays an accessible alert and retry button when the forecast request fails', async () => {
    vi.spyOn(apiClient, 'getPredictiveForecast').mockRejectedValue(
      new Error('Gemini service temporarily busy'),
    );

    renderWithClient('Gachibowli');

    await waitFor(
      () => {
        expect(screen.getByRole('alert').textContent).toContain('Gemini service temporarily busy');
      },
      {timeout: 4000},
    );

    expect(screen.getByRole('button', {name: 'Retry Analysis'})).toBeTruthy();
  });
});
