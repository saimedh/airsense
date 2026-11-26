import {AxiosError, AxiosHeaders, type InternalAxiosRequestConfig} from 'axios';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  ApiClientError,
  ApiLocalityError,
  apiHttp,
  getLastStaleNotice,
  hasStaleResponseHeader,
  onStaleData,
} from './client';

const originalAdapter = apiHttp.defaults.adapter;

afterEach(() => {
  apiHttp.defaults.adapter = originalAdapter;
});

describe('AirSense Axios API client', () => {
  it('points to the /api proxy by default', () => {
    expect(apiHttp.defaults.baseURL).toBe('/api');
  });

  it('detects stale data headers across X-AirSense-Stale, X-Data-Stale, and RFC 7234 Warning', () => {
    expect(hasStaleResponseHeader({'x-airsense-stale': 'true'})).toBeTruthy();
    expect(hasStaleResponseHeader({'x-data-stale': '1'})).toBeTruthy();
    expect(hasStaleResponseHeader({warning: '110 - "Response is Stale"'})).toBeTruthy();
    expect(hasStaleResponseHeader({'x-airsense-stale': 'false'})).toBeNull();
  });

  it('normalizes stale flag and notifies listeners via response interceptor', async () => {
    const listener = vi.fn();
    const unsubscribe = onStaleData(listener);

    apiHttp.defaults.adapter = async (config) => ({
      data: {locality: 'Gachibowli', aqi: 84, stale: false, as_of: '2026-11-20T05:00:00Z'},
      status: 200,
      statusText: 'OK',
      headers: new AxiosHeaders({'x-airsense-stale': 'true', 'x-request-id': 'req-123'}),
      config,
    });

    const res = await apiHttp.get<{stale: boolean}>('/aqi', {params: {location: 'Gachibowli'}});
    unsubscribe();

    expect(res.data.stale).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(getLastStaleNotice()?.requestId).toBe('req-123');
  });

  it('maps 422 locality errors into ApiLocalityError with suggestions', async () => {
    apiHttp.defaults.adapter = async (config) => {
      throw new AxiosError(
        'Unprocessable Entity',
        'ERR_BAD_REQUEST',
        config as InternalAxiosRequestConfig,
        undefined,
        {
          status: 422,
          statusText: 'Unprocessable Entity',
          headers: new AxiosHeaders({'x-request-id': 'req-422'}),
          config: config as InternalAxiosRequestConfig,
          data: {
            detail: {
              message: 'Unknown locality',
              suggestions: ['Gachibowli', 'HITEC City'],
            },
          },
        },
      );
    };

    await expect(apiHttp.get('/aqi', {params: {location: 'UnknownPlace'}})).rejects.toMatchObject({
      name: 'ApiLocalityError',
      status: 422,
      suggestions: ['Gachibowli', 'HITEC City'],
      requestId: 'req-422',
    });
  });

  it('maps network failures into ApiClientError', async () => {
    apiHttp.defaults.adapter = async (config) => {
      throw new AxiosError('Network Error', 'ERR_NETWORK', config as InternalAxiosRequestConfig);
    };

    await expect(apiHttp.get('/stations')).rejects.toBeInstanceOf(ApiClientError);
    await expect(apiHttp.get('/stations')).rejects.toMatchObject({
      status: null,
      code: 'ERR_NETWORK',
    });
  });
});
