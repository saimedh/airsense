import path from 'node:path';
import type {Request, Response} from 'express';
import {describe, expect, it, vi} from 'vitest';
import {
  applySecurityHeaders,
  createRateLimiter,
  isSafeHttpUrl,
  safeParseJsonObject,
  safeResolveContainedPath,
  sanitizeTextInput,
} from './security';

function makeMockRes() {
  const headers = new Map<string, string>();
  let statusCode = 200;
  let body: unknown = null;
  const res = {
    setHeader: vi.fn((k: string, v: string) => {
      headers.set(k.toLowerCase(), v);
    }),
    status: vi.fn((code: number) => {
      statusCode = code;
      return res;
    }),
    json: vi.fn((payload: unknown) => {
      body = payload;
      return res;
    }),
  } as unknown as Response;

  return {
    res,
    headers,
    getStatus: () => statusCode,
    getBody: () => body,
  };
}

describe('server security utilities', () => {
  it('sets baseline security headers without blocking iframe preview', () => {
    const {res, headers} = makeMockRes();
    const next = vi.fn();
    applySecurityHeaders({} as Request, res, next);

    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('permissions-policy')).toContain('geolocation=(self)');
    expect(headers.has('x-frame-options')).toBe(false);
    expect(next).toHaveBeenCalledOnce();
  });

  it('enforces sliding-window rate limits with Retry-After header', () => {
    const limiter = createRateLimiter({windowMs: 60_000, maxRequests: 2});
    const req = {headers: {'x-forwarded-for': '203.0.113.10'}, ip: '127.0.0.1'} as unknown as Request;

    const r1 = makeMockRes();
    const next1 = vi.fn();
    limiter(req, r1.res, next1);
    expect(next1).toHaveBeenCalledOnce();

    const r2 = makeMockRes();
    const next2 = vi.fn();
    limiter(req, r2.res, next2);
    expect(next2).toHaveBeenCalledOnce();

    const r3 = makeMockRes();
    const next3 = vi.fn();
    limiter(req, r3.res, next3);
    expect(next3).not.toHaveBeenCalled();
    expect(r3.getStatus()).toBe(429);
    expect(Number(r3.headers.get('retry-after'))).toBeGreaterThanOrEqual(1);
  });

  it('validates only http/https URLs and blocks unsafe schemes', () => {
    expect(isSafeHttpUrl('https://cpcb.nic.in/aqi')).toBe(true);
    expect(isSafeHttpUrl('http://example.com/report')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeHttpUrl('not-a-url')).toBe(false);
  });

  it('confines resolved file paths strictly inside baseDir', () => {
    const baseDir = path.resolve('/tmp/airsense-plots');
    expect(safeResolveContainedPath(baseDir, 'scatter.png', /^[a-zA-Z0-9._-]+\.png$/)).toBe(
      path.resolve(baseDir, 'scatter.png'),
    );
    expect(safeResolveContainedPath(baseDir, '../secret.png', /^[a-zA-Z0-9._-]+\.png$/)).toBeNull();
    expect(safeResolveContainedPath(baseDir, 'sub/scatter.png', /^[a-zA-Z0-9._-]+\.png$/)).toBeNull();
    expect(safeResolveContainedPath(baseDir, 'metrics.json', /^[a-zA-Z0-9._-]+\.png$/)).toBeNull();
  });

  it('strips control characters and caps length in sanitizeTextInput', () => {
    expect(sanitizeTextInput('  Gachibowli\u0000\u0007  ', 20)).toBe('Gachibowli');
    expect(sanitizeTextInput('abcdefghij', 5)).toBe('abcde');
  });

  it('parses fenced and raw JSON objects safely', () => {
    expect(safeParseJsonObject('```json\n{"aqi": 84}\n```')).toEqual({aqi: 84});
    expect(safeParseJsonObject('{"headline": "Clear skies"}')).toEqual({headline: 'Clear skies'});
    expect(safeParseJsonObject('not json')).toEqual({});
    expect(safeParseJsonObject('[1,2,3]')).toEqual({});
  });
});
