import SwaggerParser from '@apidevtools/swagger-parser';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { resetEnvCache } from '../../src/config/env.js';
import { ERROR_CODES } from '../../src/constants/errorCodes.js';

describe('Swagger UI and OpenAPI endpoints (integration)', () => {
  const originalSwaggerEnabled = process.env.SWAGGER_ENABLED;

  afterEach(() => {
    if (originalSwaggerEnabled === undefined) {
      delete process.env.SWAGGER_ENABLED;
    } else {
      process.env.SWAGGER_ENABLED = originalSwaggerEnabled;
    }
    resetEnvCache();
  });

  it('serves valid OpenAPI JSON at /api/docs.json and HTML at /api/docs/ when enabled', async () => {
    process.env.SWAGGER_ENABLED = 'true';
    resetEnvCache();
    const app = createApp();

    const jsonRes = await request(app).get('/api/docs.json');
    expect(jsonRes.status).toBe(200);
    expect(jsonRes.headers['content-type']).toContain('application/json');

    const validated = await SwaggerParser.validate(
      structuredClone(jsonRes.body) as Parameters<typeof SwaggerParser.validate>[0],
    );
    expect(validated.info.title).toBe('Farm Management System API');

    const uiRes = await request(app).get('/api/docs/');
    expect(uiRes.status).toBe(200);
    expect(uiRes.headers['content-type']).toContain('text/html');
    expect(uiRes.text).toContain('swagger-ui');

    // Relaxed CSP only on /api/docs, strict CSP preserved on /health
    expect(uiRes.headers['content-security-policy']).toContain("default-src 'self'");
    expect(uiRes.headers['content-security-policy']).toContain("script-src 'self' 'unsafe-inline'");

    const healthRes = await request(app).get('/health');
    expect(healthRes.headers['content-security-policy']).toContain("default-src 'none'");
    expect(healthRes.headers['content-security-policy']).not.toContain(
      "script-src 'self' 'unsafe-inline'",
    );
  });

  it('returns 404 with error envelope when SWAGGER_ENABLED is false', async () => {
    process.env.SWAGGER_ENABLED = 'false';
    resetEnvCache();
    const app = createApp();

    const jsonRes = await request(app).get('/api/docs.json');
    expect(jsonRes.status).toBe(404);
    expect(jsonRes.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.NOT_FOUND,
      },
    });

    const uiRes = await request(app).get('/api/docs/');
    expect(uiRes.status).toBe(404);
    expect(uiRes.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.NOT_FOUND,
      },
    });
  });
});
