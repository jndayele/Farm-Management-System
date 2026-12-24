import cookieParser from 'cookie-parser';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { resetEnvCache } from '../../../src/config/env.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { REFRESH_COOKIE_PATH } from '../../../src/constants/security.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';
import { createAuthRouter } from '../../../src/routes/auth.routes.js';
import * as farmBootstrapService from '../../../src/services/farmBootstrap.service.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';

const VALID_REGISTER_PAYLOAD = {
  farmName: 'Accra Valley Farm',
  firstName: 'Ama',
  lastName: 'Mensah',
  email: '  Ama.Mensah@AccraFarms.EXAMPLE  ',
  phone: '+233201234567',
  region: 'Greater Accra',
  district: 'Ga East',
  password: 'SavannaHarvest2026!',
};

function getSetCookies(res: request.Response): string[] {
  const header = res.headers['set-cookie'];
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function findCookieHeader(cookies: string[], name: string): string {
  const found = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) {
    throw new Error(`Expected cookie "${name}" in Set-Cookie headers`);
  }
  return found;
}

describe('POST /api/v1/auth/register (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('registers a farm with OWNER user, defaults, audit row, and proper cookie flags', async () => {
    const res = await request(app).post('/api/v1/auth/register').send(VALID_REGISTER_PAYLOAD);

    expect(res.status).toBe(201);
    const body = res.body as {
      success: boolean;
      data: {
        user: Record<string, unknown>;
        farm: Record<string, unknown>;
        csrfToken: string;
      };
    };
    expect(body.success).toBe(true);

    const data = body.data;

    expect(data.user.email).toBe('ama.mensah@accrafarms.example');
    expect(data.user.firstName).toBe('Ama');
    expect(data.user.lastName).toBe('Mensah');
    expect(data.user.role).toBe('OWNER');
    expect(data.user.isActive).toBe(true);
    expect(data.user).not.toHaveProperty('passwordHash');
    expect(data.user).not.toHaveProperty('failedLoginAttempts');
    expect(data.user).not.toHaveProperty('lockedUntil');
    expect(data.user).not.toHaveProperty('passwordChangedAt');
    expect(data).not.toHaveProperty('accessToken');
    expect(data).not.toHaveProperty('refreshToken');
    expect(typeof data.csrfToken).toBe('string');
    expect(data.csrfToken.length).toBeGreaterThan(20);

    expect(data.farm.name).toBe('Accra Valley Farm');
    expect(data.farm.region).toBe('Greater Accra');
    expect(data.farm.district).toBe('Ga East');
    expect(data.farm.currency).toBe('GHS');
    expect(data.farm.timezone).toBe('Africa/Accra');

    const cookies = getSetCookies(res);
    const accessCookie = findCookieHeader(cookies, COOKIE_NAMES.ACCESS);
    const refreshCookie = findCookieHeader(cookies, COOKIE_NAMES.REFRESH);
    const csrfCookie = findCookieHeader(cookies, COOKIE_NAMES.CSRF);

    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('Path=/');
    expect(accessCookie).toContain('SameSite=Lax');
    expect(accessCookie).not.toContain('; Secure');

    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain(`Path=${REFRESH_COOKIE_PATH}`);
    expect(refreshCookie).toContain('SameSite=Lax');
    expect(refreshCookie).not.toContain('; Secure');

    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).toContain('SameSite=Lax');
    expect(csrfCookie).toContain(`${COOKIE_NAMES.CSRF}=${data.csrfToken}`);

    const prisma = getTestPrisma();
    const farmId = data.farm.id as string;
    const userId = data.user.id as string;

    const [farm, user, categoryCount, templateCount, auditRows] = await Promise.all([
      prisma.farm.findUnique({ where: { id: farmId } }),
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.expenseCategory.count({ where: { farmId } }),
      prisma.vaccinationTemplate.count({ where: { farmId } }),
      prisma.auditLog.findMany({ where: { farmId, action: AUDIT_ACTIONS.FARM_REGISTERED } }),
    ]);

    expect(farm).not.toBeNull();
    expect(user?.role).toBe('OWNER');
    expect(user?.email).toBe('ama.mensah@accrafarms.example');
    expect(categoryCount).toBe(8);
    expect(templateCount).toBe(2);
    expect(auditRows).toHaveLength(1);
    expect(auditRows[0]?.userId).toBe(userId);
    expect(JSON.stringify(auditRows[0])).not.toContain(VALID_REGISTER_PAYLOAD.password);
  });

  it('returns 409 CONFLICT when registering a duplicate email with different casing', async () => {
    const first = await request(app).post('/api/v1/auth/register').send(VALID_REGISTER_PAYLOAD);
    expect(first.status).toBe(201);

    const second = await request(app)
      .post('/api/v1/auth/register')
      .send({
        ...VALID_REGISTER_PAYLOAD,
        email: 'AMA.MENSAH@ACCRAFARMS.EXAMPLE',
      });

    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.CONFLICT,
        message: 'An account with this email already exists',
      },
    });
  });

  it.each([
    ['weak password (too short)', { password: 'short1' }],
    ['common password', { password: 'password123' }],
    ['password containing email local part', { password: 'ama.mensah-secret-99' }],
    ['missing farmName', { farmName: undefined }],
    ['missing email', { email: undefined }],
    ['extra key role', { role: 'OWNER' }],
    ['extra key farmId', { farmId: '00000000-0000-4000-8000-000000000000' }],
    ['extra key isActive', { isActive: true }],
  ])('returns 422 for %s', async (_label, override) => {
    const payload = { ...VALID_REGISTER_PAYLOAD, ...override };
    const res = await request(app).post('/api/v1/auth/register').send(payload);

    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
      },
    });
  });

  it('rolls back farm and user if bootstrapFarmDefaults throws', async () => {
    vi.spyOn(farmBootstrapService, 'bootstrapFarmDefaults').mockRejectedValueOnce(
      new Error('Simulated bootstrap failure'),
    );

    const res = await request(app).post('/api/v1/auth/register').send(VALID_REGISTER_PAYLOAD);
    expect(res.status).toBe(500);

    const prisma = getTestPrisma();
    const [farms, users, audits] = await Promise.all([
      prisma.farm.count(),
      prisma.user.count(),
      prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.FARM_REGISTERED } }),
    ]);

    expect(farms).toBe(0);
    expect(users).toBe(0);
    expect(audits).toBe(0);
  });

  it('returns 429 after exceeding AUTH_RATE_LIMIT_MAX on register', async () => {
    const originalMax = process.env['AUTH_RATE_LIMIT_MAX'];
    process.env['AUTH_RATE_LIMIT_MAX'] = '2';
    resetEnvCache();

    try {
      const limitedApp = express();
      limitedApp.use(requestIdMiddleware);
      limitedApp.use(express.json());
      limitedApp.use(cookieParser());
      limitedApp.use('/api/v1/auth', createAuthRouter());
      limitedApp.use(errorHandlerMiddleware);

      // Invalid payloads still count toward the auth limiter without creating DB rows
      const first = await request(limitedApp).post('/api/v1/auth/register').send({});
      const second = await request(limitedApp).post('/api/v1/auth/register').send({});
      const third = await request(limitedApp).post('/api/v1/auth/register').send({});

      expect(first.status).toBe(422);
      expect(second.status).toBe(422);
      expect(third.status).toBe(429);
      expect(third.body).toMatchObject({
        success: false,
        error: {
          code: ERROR_CODES.RATE_LIMITED,
        },
      });
    } finally {
      if (originalMax === undefined) {
        delete process.env['AUTH_RATE_LIMIT_MAX'];
      } else {
        process.env['AUTH_RATE_LIMIT_MAX'] = originalMax;
      }
      resetEnvCache();
    }
  });
});
