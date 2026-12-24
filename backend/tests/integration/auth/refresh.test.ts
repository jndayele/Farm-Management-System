import { UserRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { ROLE_PERMISSIONS } from '../../../src/constants/permissions.js';
import { REFRESH_REUSE_GRACE_SECONDS } from '../../../src/constants/security.js';
import { sha256Hex } from '../../../src/utils/crypto.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';

const PASSWORD = 'SavannaHarvest2026!';
const EMAIL = 'ama@accrafarms.example';

interface AuthBody {
  success: boolean;
  data: {
    user: { id: string; role: UserRole; email: string };
    farm: { id: string };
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

function extractCookieValue(res: request.Response, name: string): string {
  const match = getSetCookies(res).find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Cookie "${name}" not found`);
  }
  const pair = match.split(';')[0] ?? '';
  return pair.slice(name.length + 1);
}

describe('POST /api/v1/auth/refresh (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  async function registerOwner() {
    const res = await request(app).post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: EMAIL,
      password: PASSWORD,
    });
    expect(res.status).toBe(201);
    const body = res.body as AuthBody;
    return {
      userId: body.data.user.id,
      farmId: body.data.farm.id,
      refreshToken: extractCookieValue(res, COOKIE_NAMES.REFRESH),
      csrfToken: extractCookieValue(res, COOKIE_NAMES.CSRF),
    };
  }

  it('rotates cookies within the same family without requiring an access cookie', async () => {
    const { userId, refreshToken: oldRefresh, csrfToken: oldCsrf } = await registerOwner();
    const prisma = getTestPrisma();

    const oldRowBefore = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(oldRefresh) },
    });
    expect(oldRowBefore).not.toBeNull();

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${oldRefresh}`, `${COOKIE_NAMES.CSRF}=${oldCsrf}`])
      .set('X-CSRF-Token', oldCsrf)
      .send();

    expect(res.status).toBe(200);
    const body = res.body as AuthBody;
    expect(body.success).toBe(true);
    expect(body.data.user.id).toBe(userId);
    expect(typeof body.data.csrfToken).toBe('string');
    expect(body.data.csrfToken).not.toBe(oldCsrf);

    const newRefresh = extractCookieValue(res, COOKIE_NAMES.REFRESH);
    const newAccess = extractCookieValue(res, COOKIE_NAMES.ACCESS);
    const newCsrf = extractCookieValue(res, COOKIE_NAMES.CSRF);
    expect(newRefresh).not.toBe(oldRefresh);
    expect(newAccess.length).toBeGreaterThan(10);
    expect(newCsrf).toBe(body.data.csrfToken);

    const [oldRowAfter, newRow, audits] = await Promise.all([
      prisma.refreshToken.findUnique({ where: { tokenHash: sha256Hex(oldRefresh) } }),
      prisma.refreshToken.findUnique({ where: { tokenHash: sha256Hex(newRefresh) } }),
      prisma.auditLog.findMany({ where: { userId, action: AUDIT_ACTIONS.TOKEN_REFRESHED } }),
    ]);

    expect(newRow).not.toBeNull();
    expect(newRow?.familyId).toBe(oldRowBefore?.familyId);
    expect(oldRowAfter?.revokedAt).not.toBeNull();
    expect(oldRowAfter?.replacedById).toBe(newRow?.id);
    expect(audits).toHaveLength(1);
  });

  it('rejects missing or wrong CSRF header with 403 and extra body keys with 422', async () => {
    const { refreshToken, csrfToken } = await registerOwner();

    const missingCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
        `${COOKIE_NAMES.CSRF}=${csrfToken}`,
      ]);
    expect(missingCsrf.status).toBe(403);

    const wrongCsrf = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
        `${COOKIE_NAMES.CSRF}=${csrfToken}`,
      ])
      .set('X-CSRF-Token', 'wrong-csrf-token-value');
    expect(wrongCsrf.status).toBe(403);

    const extraKey = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
        `${COOKIE_NAMES.CSRF}=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken)
      .send({ refreshToken: 'not-allowed' });
    expect(extraKey.status).toBe(422);
  });

  it('returns 401 and clears cookies when no refresh cookie is provided', async () => {
    const csrf = 'sample-csrf-token-value';
    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `${COOKIE_NAMES.CSRF}=${csrf}`)
      .set('X-CSRF-Token', csrf);

    expect(res.status).toBe(401);
    const body = res.body as ErrorBody;
    expect(body.error.code).toBe(ERROR_CODES.UNAUTHORIZED);
    expect(body.error.message).toBe('Invalid or expired session');

    const cookies = getSetCookies(res);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.ACCESS}=;`))).toBe(true);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.REFRESH}=;`))).toBe(true);
    expect(cookies.some((c) => c.startsWith(`${COOKIE_NAMES.CSRF}=;`))).toBe(true);
  });

  it('returns 401 without revoking the family when replayed within the grace window', async () => {
    const { refreshToken: oldRefresh, csrfToken: oldCsrf } = await registerOwner();

    const firstRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${oldRefresh}`, `${COOKIE_NAMES.CSRF}=${oldCsrf}`])
      .set('X-CSRF-Token', oldCsrf);
    expect(firstRefresh.status).toBe(200);
    const newRefresh = extractCookieValue(firstRefresh, COOKIE_NAMES.REFRESH);
    const newCsrf = extractCookieValue(firstRefresh, COOKIE_NAMES.CSRF);

    // Replay old token immediately (within 10s grace window)
    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${oldRefresh}`, `${COOKIE_NAMES.CSRF}=${oldCsrf}`])
      .set('X-CSRF-Token', oldCsrf);
    expect(replay.status).toBe(401);

    // Newest token in the family must still work
    const subsequent = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${newRefresh}`, `${COOKIE_NAMES.CSRF}=${newCsrf}`])
      .set('X-CSRF-Token', newCsrf);
    expect(subsequent.status).toBe(200);
  });

  it('revokes the whole family and audits TOKEN_REUSE_DETECTED on replay after grace window', async () => {
    const { userId, refreshToken: oldRefresh, csrfToken: oldCsrf } = await registerOwner();
    const prisma = getTestPrisma();

    const firstRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${oldRefresh}`, `${COOKIE_NAMES.CSRF}=${oldCsrf}`])
      .set('X-CSRF-Token', oldCsrf);
    expect(firstRefresh.status).toBe(200);
    const newRefresh = extractCookieValue(firstRefresh, COOKIE_NAMES.REFRESH);
    const newCsrf = extractCookieValue(firstRefresh, COOKIE_NAMES.CSRF);

    // Age old token's revokedAt past the grace window
    await prisma.refreshToken.update({
      where: { tokenHash: sha256Hex(oldRefresh) },
      data: { revokedAt: new Date(Date.now() - (REFRESH_REUSE_GRACE_SECONDS + 5) * 1000) },
    });

    const replay = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${oldRefresh}`, `${COOKIE_NAMES.CSRF}=${oldCsrf}`])
      .set('X-CSRF-Token', oldCsrf);
    expect(replay.status).toBe(401);
    expect((replay.body as ErrorBody).error.message).toBe('Invalid or expired session');

    const reuseAudits = await prisma.auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.TOKEN_REUSE_DETECTED },
    });
    expect(reuseAudits).toHaveLength(1);

    // Newest token must now also fail
    const newestAttempt = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`${COOKIE_NAMES.REFRESH}=${newRefresh}`, `${COOKIE_NAMES.CSRF}=${newCsrf}`])
      .set('X-CSRF-Token', newCsrf);
    expect(newestAttempt.status).toBe(401);

    const newRowAfterReuse = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(newRefresh) },
    });
    expect(newRowAfterReuse?.revokedAt).not.toBeNull();
  });

  it('returns 401 when user becomes inactive', async () => {
    const { userId, refreshToken, csrfToken } = await registerOwner();
    await getTestPrisma().user.update({ where: { id: userId }, data: { isActive: false } });

    const res = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
        `${COOKIE_NAMES.CSRF}=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken);
    expect(res.status).toBe(401);
  });

  it('reflects a role changed in the database on refresh response and new access token', async () => {
    const { userId, refreshToken, csrfToken } = await registerOwner();
    await getTestPrisma().user.update({ where: { id: userId }, data: { role: UserRole.WORKER } });

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [
        `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
        `${COOKIE_NAMES.CSRF}=${csrfToken}`,
      ])
      .set('X-CSRF-Token', csrfToken);
    expect(refreshRes.status).toBe(200);
    expect((refreshRes.body as AuthBody).data.user.role).toBe(UserRole.WORKER);

    const newAccess = extractCookieValue(refreshRes, COOKIE_NAMES.ACCESS);
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${COOKIE_NAMES.ACCESS}=${newAccess}`);
    expect(meRes.status).toBe(200);
    const meBody = meRes.body as { data: { user: { role: UserRole }; permissions: string[] } };
    expect(meBody.data.user.role).toBe(UserRole.WORKER);
    expect(meBody.data.permissions).toEqual(ROLE_PERMISSIONS.WORKER);
  });

  it('allows exactly one 200 when two parallel refreshes share the same cookie', async () => {
    const { refreshToken, csrfToken } = await registerOwner();

    const [first, second] = await Promise.all([
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [
          `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
          `${COOKIE_NAMES.CSRF}=${csrfToken}`,
        ])
        .set('X-CSRF-Token', csrfToken),
      request(app)
        .post('/api/v1/auth/refresh')
        .set('Cookie', [
          `${COOKIE_NAMES.REFRESH}=${refreshToken}`,
          `${COOKIE_NAMES.CSRF}=${csrfToken}`,
        ])
        .set('X-CSRF-Token', csrfToken),
    ]);

    const statuses = [first.status, second.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 401]);
  });
});
