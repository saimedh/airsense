import path from 'node:path';
import type {NextFunction, Request, Response} from 'express';

/**
 * Sets baseline browser security headers compatible with embedded preview iframes.
 */
export function applySecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(self), microphone=(self)');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  next();
}

export interface RateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  maxTrackedClients?: number;
}

/**
 * Memory-bounded sliding-window rate limiter keyed by client IP.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const {windowMs, maxRequests, maxTrackedClients = 2000} = options;
  const buckets = new Map<string, number[]>();

  function getClientKey(req: Request): string {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) {
      return forwarded.split(',')[0].trim();
    }
    return req.ip || req.socket?.remoteAddress || 'unknown';
  }

  return function rateLimitMiddleware(req: Request, res: Response, next: NextFunction): void {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = getClientKey(req);

    // Periodically evict stale entries to keep memory strictly bounded
    if (buckets.size >= maxTrackedClients) {
      for (const [k, timestamps] of buckets) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          buckets.delete(k);
        }
      }
    }

    const existing = buckets.get(key) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldestInWindow + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        detail: `Too many requests. Please wait ${retryAfterSec} seconds and retry.`,
      });
      return;
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}

/**
 * Allows only valid http: or https: URLs, blocking javascript:, data:, file:, etc.
 */
export function isSafeHttpUrl(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Resolves a filename strictly within baseDir using a trailing path.sep boundary check.
 * Returns null if the filename contains traversal segments or fails the allowlist pattern.
 */
export function safeResolveContainedPath(
  baseDir: string,
  filename: string,
  allowedPattern: RegExp = /^[a-zA-Z0-9._-]+$/,
): string | null {
  const cleaned = String(filename || '').trim();
  if (!cleaned || cleaned.includes('/') || cleaned.includes('\\') || cleaned.includes('..')) {
    return null;
  }
  if (!allowedPattern.test(cleaned)) {
    return null;
  }
  const resolvedBase = path.resolve(baseDir);
  const candidate = path.resolve(resolvedBase, cleaned);
  if (!candidate.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return candidate;
}

/**
 * Normalizes untrusted string input by stripping non-printable control characters and capping length.
 */
export function sanitizeTextInput(
  raw: unknown,
  maxLength: number,
  options?: {allowNewlines?: boolean},
): string {
  const str = typeof raw === 'string' ? raw : String(raw ?? '');
  const controlPattern = options?.allowNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g;
  return str.replace(controlPattern, ' ').trim().slice(0, maxLength);
}

/**
 * Parses a JSON object from model output, tolerating optional markdown code fences.
 */
export function safeParseJsonObject(raw: string | undefined): Record<string, unknown> {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return {};
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed: unknown = JSON.parse(unwrapped);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}
