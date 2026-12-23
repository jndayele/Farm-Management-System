import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { notFoundMiddleware } from '../../../src/middlewares/notFound.js';
import {
  createAuthRateLimiter,
  createGlobalRateLimiter,
} from '../../../src/middlewares/rateLimit.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';

function okHandler(_req: express.Request, res: express.Response): void {
  res.json({ success: true, data: { ok: true } });
}

function createLimitedApp(limiter: express.RequestHandler, paths: string[]): Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(limiter);
  for (const path of paths) {
    app.get(path, okHandler);
  }
  app.use(notFoundMiddleware);
  app.use(errorHandlerMiddleware);
  return app;
}

describe('rate limit middleware (integration)', () => {
  it('returns 429 with the standard error envelope and Retry-After on the 4th request', async () => {
    const app = createLimitedApp(createGlobalRateLimiter({ windowMs: 60_000, max: 3 }), ['/test']);

    for (let index = 0; index < 3; index += 1) {
      const allowed = await request(app).get('/test');
      expect(allowed.status).toBe(200);
    }

    const limited = await request(app).get('/test');

    expect(limited.status).toBe(429);
    expect(limited.headers['retry-after']).toBeDefined();
    expect(Number(limited.headers['retry-after'])).toBeGreaterThan(0);
    expect(limited.body).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.RATE_LIMITED,
        message: 'Too many requests, please try again later',
        requestId: expect.any(String) as string,
      },
    });
  });

  it('skips /health and /ready in the global limiter', async () => {
    const originalMax = process.env['RATE_LIMIT_MAX'];
    process.env['RATE_LIMIT_MAX'] = '1';
    resetEnvCache();

    try {
      const app = createApp();

      expect((await request(app).get('/health')).status).toBe(200);
      expect((await request(app).get('/health')).status).toBe(200);
      expect((await request(app).get('/ready')).status).toBe(200);
      expect((await request(app).get('/ready')).status).toBe(200);

      expect((await request(app).get('/api/v1')).status).toBe(200);
      expect((await request(app).get('/api/v1')).status).toBe(429);
    } finally {
      if (originalMax === undefined) {
        delete process.env['RATE_LIMIT_MAX'];
      } else {
        process.env['RATE_LIMIT_MAX'] = originalMax;
      }
      resetEnvCache();
    }
  });

  it('keeps separate counters for auth limiters with different names', async () => {
    const app = express();
    app.use(requestIdMiddleware);
    app.get('/login', createAuthRateLimiter('login', { windowMs: 60_000, max: 1 }), okHandler);
    app.get(
      '/register',
      createAuthRateLimiter('register', { windowMs: 60_000, max: 1 }),
      okHandler,
    );
    app.use(errorHandlerMiddleware);

    expect((await request(app).get('/login')).status).toBe(200);
    expect((await request(app).get('/login')).status).toBe(429);

    expect((await request(app).get('/register')).status).toBe(200);
    expect((await request(app).get('/register')).status).toBe(429);
  });

  it('starts with fresh counters for each new app instance', async () => {
    const originalMax = process.env['RATE_LIMIT_MAX'];
    process.env['RATE_LIMIT_MAX'] = '1';
    resetEnvCache();

    try {
      const firstApp = createApp();
      expect((await request(firstApp).get('/api/v1')).status).toBe(200);
      expect((await request(firstApp).get('/api/v1')).status).toBe(429);

      const secondApp = createApp();
      expect((await request(secondApp).get('/api/v1')).status).toBe(200);
    } finally {
      if (originalMax === undefined) {
        delete process.env['RATE_LIMIT_MAX'];
      } else {
        process.env['RATE_LIMIT_MAX'] = originalMax;
      }
      resetEnvCache();
    }
  });
});
