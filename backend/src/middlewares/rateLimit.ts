import type { NextFunction, Request, Response } from 'express';
import { rateLimit, type Options, type RateLimitInfo } from 'express-rate-limit';
import { getEnv } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { TooManyRequestsError } from '../utils/errors.js';

const rateLimitLogger = createLogger('rate-limit');

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
}

// Limits use express-rate-limit's in-memory store: counters are per limiter instance (and therefore
// per app instance), reset on restart, and are not shared across multiple server instances. We do
// not use Redis for rate limiting.
//
// The default IP key generator handles IPv6 subnets automatically and relies on req.ip. On Render,
// TRUST_PROXY must be set to the correct hop count so req.ip reflects the real client rather than
// the proxy address.

function getRetryAfterSeconds(req: Request, optionsUsed: Options): number {
  const augmented = req as Request & { rateLimit?: RateLimitInfo };
  const resetTime = augmented.rateLimit?.resetTime;
  if (resetTime instanceof Date) {
    return Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000));
  }
  return Math.max(1, Math.ceil(optionsUsed.windowMs / 1000));
}

function getRequestId(req: Request): string | undefined {
  const requestId: unknown = req.id;
  return typeof requestId === 'string' ? requestId : undefined;
}

function createLimitHandler(name: string) {
  return (req: Request, res: Response, next: NextFunction, optionsUsed: Options): void => {
    const retryAfterSeconds = getRetryAfterSeconds(req, optionsUsed);
    res.setHeader('Retry-After', String(retryAfterSeconds));

    const requestId = getRequestId(req);
    rateLimitLogger.warn(
      {
        limiter: name,
        route: req.path,
        ...(requestId !== undefined ? { requestId } : {}),
      },
      'Rate limit exceeded',
    );

    next(new TooManyRequestsError('Too many requests, please try again later'));
  };
}

function isHealthCheckPath(req: Request): boolean {
  return req.path === '/health' || req.path === '/ready';
}

export function createGlobalRateLimiter(options?: RateLimitOptions) {
  const env = getEnv();
  return rateLimit({
    windowMs: options?.windowMs ?? env.RATE_LIMIT_WINDOW_MS,
    limit: options?.max ?? env.RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    skip: isHealthCheckPath,
    handler: createLimitHandler('global'),
  });
}

export function createAuthRateLimiter(name: string, options?: RateLimitOptions) {
  const env = getEnv();
  return rateLimit({
    windowMs: options?.windowMs ?? env.RATE_LIMIT_WINDOW_MS,
    limit: options?.max ?? env.AUTH_RATE_LIMIT_MAX,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: createLimitHandler(`auth:${name}`),
  });
}
