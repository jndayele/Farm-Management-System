import argon2 from 'argon2';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { getEnv } from '../../../src/config/env.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { sha256Hex } from '../../../src/utils/crypto.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

const PASSWORD = 'SavannaHarvest2026!';
const WRONG_PASSWORD = 'WrongPassword2026!';
const EMAIL = 'ama@accrafarms.example';

interface LoginBody {
  success: boolean;
  data: {
    user: Record<string, unknown>;
    farm: Record<string, unknown>;
    csrfToken: string;
  };
}

interface ErrorBody {
  success: boolean;
  error: {
    code: string;
    message: string;
  };
}

function getSetCookies(res: request.Response): string[] {
  const header: unknown = res.headers['set-cookie'];
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? (header as string[]) : [header as string];
}

describe('POST /api/v1/auth/login (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  async function registerOwner(): Promise<{ userId: string; farmId: string }> {
    const res = await request(app).post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: EMAIL,
      password: PASSWORD,
    });
    expect(res.status).toBe(201);
    const body = res.body as LoginBody;
    return {
      userId: body.data.user.id as string,
      farmId: body.data.farm.id as string,
    };
  }

  it('logs in with valid credentials, sets cookies, returns csrfToken, and omits passwordHash', async () => {
    const { userId } = await registerOwner();

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: '  AMA@ACCRAFARMS.EXAMPLE ', password: PASSWORD });

    const body = res.body as LoginBody;
    expect(res.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data.user.id).toBe(userId);
    expect(body.data.user).not.toHaveProperty('passwordHash');
    expect(body.data.user).not.toHaveProperty('failedLoginAttempts');
    expect(body.data.user).not.toHaveProperty('lockedUntil');
    expect(body.data.user.lastLoginAt).not.toBeNull();
    expect(typeof body.data.csrfToken).toBe('string');

    const cookies = getSetCookies(res);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.ACCESS}=`))).toBe(true);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.REFRESH}=`))).toBe(true);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.CSRF}=`))).toBe(true);

    const audits = await getTestPrisma().auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.LOGIN_SUCCESS },
    });
    expect(audits).toHaveLength(1);
    expect(JSON.stringify(audits[0]?.metadata ?? {})).not.toContain(EMAIL);
    expect(JSON.stringify(audits[0]?.metadata ?? {})).not.toContain(PASSWORD);
  });

  it('returns identical status and body for unknown email, wrong password, and inactive user', async () => {
    const { userId } = await registerOwner();
    const requestId = 'same-req-id-for-comparison';

    const unknownRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', requestId)
      .send({ email: 'nobody@accrafarms.example', password: PASSWORD });

    const wrongPassRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', requestId)
      .send({ email: EMAIL, password: WRONG_PASSWORD });

    await getTestPrisma().user.update({
      where: { id: userId },
      data: { isActive: false },
    });

    const inactiveRes = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Request-Id', requestId)
      .send({ email: EMAIL, password: PASSWORD });

    expect(unknownRes.status).toBe(401);
    expect(wrongPassRes.status).toBe(401);
    expect(inactiveRes.status).toBe(401);
    expect(wrongPassRes.body).toEqual(unknownRes.body);
    expect(inactiveRes.body).toEqual(unknownRes.body);
    const unknownBody = unknownRes.body as ErrorBody;
    expect(unknownBody.error.message).toBe('Invalid email or password');

    const failedAudits = await getTestPrisma().auditLog.findMany({
      where: { action: AUDIT_ACTIONS.LOGIN_FAILED },
      orderBy: { createdAt: 'asc' },
    });
    expect(failedAudits).toHaveLength(3);

    const unknownAudit = failedAudits.find((row) => row.farmId === null);
    expect(unknownAudit).toBeDefined();
    expect(unknownAudit?.metadata).toMatchObject({
      emailHash: sha256Hex('nobody@accrafarms.example').slice(0, 12),
    });
    expect(JSON.stringify(unknownAudit?.metadata)).not.toContain('nobody@accrafarms.example');
    expect(JSON.stringify(unknownAudit?.metadata)).not.toContain(PASSWORD);

    const inactiveAudit = failedAudits.find(
      (row) =>
        typeof row.metadata === 'object' &&
        row.metadata !== null &&
        (row.metadata as Record<string, unknown>).reason === 'inactive',
    );
    expect(inactiveAudit?.userId).toBe(userId);
  });

  it('increments failure counter, locks on 5th failure, returns 429 while locked, and unlocks after expiry', async () => {
    const { userId } = await registerOwner();
    const prisma = getTestPrisma();
    const maxAttempts = getEnv().LOGIN_MAX_FAILED_ATTEMPTS;
    expect(maxAttempts).toBe(5);

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: WRONG_PASSWORD });

      expect(res.status).toBe(401);
      const user = await prisma.user.findUnique({ where: { id: userId } });
      expect(user?.failedLoginAttempts).toBe(attempt);

      if (attempt < maxAttempts) {
        expect(user?.lockedUntil).toBeNull();
      } else {
        expect(user?.lockedUntil).not.toBeNull();
        expect(user!.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
      }
    }

    // Even the correct password must be rejected with 429 while locked
    const lockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });

    expect(lockedRes.status).toBe(429);
    expect(lockedRes.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.RATE_LIMITED,
        message: 'Too many failed attempts. Try again later.',
      },
    });

    const lockAudits = await prisma.auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.LOGIN_LOCKED },
    });
    expect(lockAudits.length).toBeGreaterThanOrEqual(2);

    // Move lockedUntil to the past -> login succeeds and counter resets
    await prisma.user.update({
      where: { id: userId },
      data: { lockedUntil: new Date(Date.now() - 60_000) },
    });

    const unlockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });

    expect(unlockedRes.status).toBe(200);
    const resetUser = await prisma.user.findUnique({ where: { id: userId } });
    expect(resetUser?.failedLoginAttempts).toBe(0);
    expect(resetUser?.lockedUntil).toBeNull();
  });

  it('resets failedLoginAttempts on successful login before lock threshold', async () => {
    const { userId } = await registerOwner();
    const prisma = getTestPrisma();

    await request(app).post('/api/v1/auth/login').send({ email: EMAIL, password: WRONG_PASSWORD });
    await request(app).post('/api/v1/auth/login').send({ email: EMAIL, password: WRONG_PASSWORD });

    const before = await prisma.user.findUnique({ where: { id: userId } });
    expect(before?.failedLoginAttempts).toBe(2);

    const ok = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    expect(ok.status).toBe(200);

    const after = await prisma.user.findUnique({ where: { id: userId } });
    expect(after?.failedLoginAttempts).toBe(0);
  });

  it('upgrades a password hash with weaker Argon2 parameters on login', async () => {
    const farm = await createFarm();
    const weakHash = await argon2.hash(PASSWORD, {
      type: argon2.argon2id,
      memoryCost: 1024,
      timeCost: 1,
      parallelism: 1,
    });
    const user = await createUser(farm.id, {
      email: 'weakhash@test.local',
      passwordHash: weakHash,
    });

    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: PASSWORD });

    expect(res.status).toBe(200);

    const updated = await getTestPrisma().user.findUnique({ where: { id: user.id } });
    expect(updated?.passwordHash).not.toBe(weakHash);
    expect(updated?.passwordHash).toContain(`m=${getEnv().ARGON2_MEMORY_KIB}`);
  });

  it('creates a distinct refresh token family on each login', async () => {
    const { userId } = await registerOwner();

    const first = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    const second = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);

    const tokens = await getTestPrisma().refreshToken.findMany({
      where: { userId },
      select: { familyId: true },
    });
    const distinctFamilies = new Set(tokens.map((t) => t.familyId));
    // 1 from register + 2 from login
    expect(distinctFamilies.size).toBe(3);
  });
});
