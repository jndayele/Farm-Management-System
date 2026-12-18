import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import * as database from '../../src/config/database.js';
import { APP_NAME } from '../../src/constants/app.js';
import { ERROR_CODES } from '../../src/constants/errorCodes.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('Express app (integration)', () => {
  const app = createApp();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await database.disconnectDatabase();
  });

  it('GET /health returns 200 with success envelope', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        uptimeSeconds: expect.any(Number) as number,
      },
    });
  });

  it('GET /ready returns 200 when DB is up', async () => {
    const res = await request(app).get('/ready');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ready',
        checks: {
          database: {
            ok: true,
            latencyMs: expect.any(Number) as number,
          },
        },
      },
    });
  });

  it('GET /ready returns 503 SERVICE_UNAVAILABLE with requestId when DB check fails', async () => {
    vi.spyOn(database, 'checkDatabaseHealth').mockResolvedValueOnce({
      ok: false,
      latencyMs: 10,
    });

    const res = await request(app).get('/ready').set('X-Request-Id', 'req-ready-fail-01');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Service is not ready',
        requestId: 'req-ready-fail-01',
      },
    });
  });

  it('GET /api/v1 returns 200 with name and version', async () => {
    const res = await request(app).get('/api/v1');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        name: APP_NAME,
        version: expect.stringMatching(/^\d+\.\d+\.\d+/) as string,
        status: 'ok',
        timestamp: expect.any(String) as string,
      },
    });
  });

  it('returns 404 NOT_FOUND with error envelope for unknown routes', async () => {
    const res = await request(app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: 'Route GET /does-not-exist not found',
        requestId: expect.stringMatching(UUID_REGEX) as string,
      },
    });
  });

  it('returns 400 BAD_REQUEST for malformed JSON and 413 for payload > 100kb', async () => {
    const malformed = await request(app)
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(malformed.status).toBe(400);
    expect(malformed.body).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Malformed JSON',
        requestId: expect.stringMatching(UUID_REGEX) as string,
      },
    });

    const oversized = await request(app)
      .post('/api/v1')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ data: 'x'.repeat(120 * 1024) }));

    expect(oversized.status).toBe(413);
    expect(oversized.body).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Payload too large',
        requestId: expect.stringMatching(UUID_REGEX) as string,
      },
    });
  });

  it('removes X-Powered-By and sets Helmet security headers', async () => {
    const res = await request(app).get('/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  });

  it('enforces CORS allowlist and handles preflight OPTIONS', async () => {
    const allowed = await request(app).get('/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const disallowed = await request(app).get('/health').set('Origin', 'https://evil.example.com');
    expect(disallowed.status).toBe(200);
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();
    expect(disallowed.headers['access-control-allow-credentials']).toBeUndefined();

    const preflight = await request(app)
      .options('/api/v1')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST');
    expect(preflight.status).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  });

  it('echoes valid X-Request-Id, generates UUID when missing, and includes it in error bodies', async () => {
    const echoed = await request(app).get('/health').set('X-Request-Id', 'custom_req-001');
    expect(echoed.headers['x-request-id']).toBe('custom_req-001');

    const generated = await request(app).get('/nope');
    const reqId = generated.headers['x-request-id'];
    expect(reqId).toMatch(UUID_REGEX);
    expect((generated.body as { error: { requestId: string } }).error.requestId).toBe(reqId);
  });
});
