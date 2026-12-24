import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { csrfProtection, originCheck } from '../../../src/middlewares/csrf.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';

function createCsrfApp(): Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(cookieParser());
  app.use(express.json());
  app.post('/origin', originCheck, (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.get('/origin', originCheck, (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.post('/csrf', csrfProtection, (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.get('/csrf', csrfProtection, (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.use(errorHandlerMiddleware);
  return app;
}

const ALLOWED_ORIGIN = 'http://localhost:5173';

describe('originCheck middleware (integration)', () => {
  const app = createCsrfApp();

  it('allows an allowed origin on unsafe methods', async () => {
    const res = await request(app).post('/origin').set('Origin', ALLOWED_ORIGIN);

    expect(res.status).toBe(200);
  });

  it('rejects a disallowed origin on unsafe methods with 403', async () => {
    const res = await request(app).post('/origin').set('Origin', 'https://evil.example.com');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.FORBIDDEN,
        message: 'Origin not allowed',
      },
    });
  });

  it('allows requests without an Origin header', async () => {
    const res = await request(app).post('/origin');

    expect(res.status).toBe(200);
  });

  it('ignores Origin on safe methods', async () => {
    const res = await request(app).get('/origin').set('Origin', 'https://evil.example.com');

    expect(res.status).toBe(200);
  });

  it('returns 403 rather than 404 for a disallowed Origin on a POST to an unknown route', async () => {
    const fullApp = createApp();

    const res = await request(fullApp)
      .post('/does-not-exist')
      .set('Origin', 'https://evil.example.com');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.FORBIDDEN,
        message: 'Origin not allowed',
      },
    });
  });
});

describe('csrfProtection middleware (integration)', () => {
  const app = createCsrfApp();
  const cookieHeader = (token: string): string => `${COOKIE_NAMES.CSRF}=${token}`;

  it('rejects a missing X-CSRF-Token header on unsafe methods', async () => {
    const res = await request(app).post('/csrf').set('Cookie', cookieHeader('csrf-token-1'));

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.FORBIDDEN,
        message: 'Invalid CSRF token',
      },
    });
  });

  it('rejects a mismatched header and cookie', async () => {
    const res = await request(app)
      .post('/csrf')
      .set('Cookie', cookieHeader('csrf-token-1'))
      .set('X-CSRF-Token', 'csrf-token-2');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.FORBIDDEN,
        message: 'Invalid CSRF token',
      },
    });
  });

  it('passes when the header matches the cookie', async () => {
    const res = await request(app)
      .post('/csrf')
      .set('Cookie', cookieHeader('csrf-token-1'))
      .set('X-CSRF-Token', 'csrf-token-1');

    expect(res.status).toBe(200);
  });

  it('passes safe methods without a CSRF token', async () => {
    const res = await request(app).get('/csrf');

    expect(res.status).toBe(200);
  });
});
