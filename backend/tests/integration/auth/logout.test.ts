import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { rotateRefreshToken } from '../../../src/services/auth/refreshToken.service.js';
import { sha256Hex } from '../../../src/utils/crypto.js';
import { UnauthorizedError } from '../../../src/utils/errors.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';

const PASSWORD = 'SavannaHarvest2026!';

function extractCookieValue(headers: Record<string, unknown>, name: string): string {
  const raw = headers['set-cookie'];
  const list = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  const match = list.find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Cookie "${name}" not found`);
  }
  const pair = match.split(';')[0] ?? '';
  return pair.slice(name.length + 1);
}

describe('POST /api/v1/auth/logout (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('revokes refresh family, clears cookies, records LOGOUT audit, and tolerates missing cookies', async () => {
    const agent = request.agent(app);

    const registerRes = await agent.post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@accrafarms.example',
      password: PASSWORD,
    });
    expect(registerRes.status).toBe(201);

    const registerBody = registerRes.body as { data: { user: { id: string } } };
    const oldAccessToken = extractCookieValue(registerRes.headers, COOKIE_NAMES.ACCESS);
    const oldRefreshToken = extractCookieValue(registerRes.headers, COOKIE_NAMES.REFRESH);

    const logoutRes = await agent.post('/api/v1/auth/logout');
    expect(logoutRes.status).toBe(204);

    const clearedHeaders: unknown = logoutRes.headers['set-cookie'];
    const clearedList = Array.isArray(clearedHeaders)
      ? (clearedHeaders as string[])
      : typeof clearedHeaders === 'string'
        ? [clearedHeaders]
        : [];
    expect(clearedList.some((c) => c.startsWith(`${COOKIE_NAMES.ACCESS}=;`))).toBe(true);
    expect(clearedList.some((c) => c.startsWith(`${COOKIE_NAMES.REFRESH}=;`))).toBe(true);
    expect(clearedList.some((c) => c.startsWith(`${COOKIE_NAMES.CSRF}=;`))).toBe(true);

    const prisma = getTestPrisma();
    const tokenRow = await prisma.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(oldRefreshToken) },
    });
    expect(tokenRow?.revokedAt).not.toBeNull();

    const logoutAudits = await prisma.auditLog.findMany({
      where: { action: AUDIT_ACTIONS.LOGOUT },
    });
    expect(logoutAudits).toHaveLength(1);
    expect(logoutAudits[0]?.userId).toBe(registerBody.data.user.id);

    // Calling logout again with no cookies still returns 204
    const secondLogoutRes = await agent.post('/api/v1/auth/logout');
    expect(secondLogoutRes.status).toBe(204);

    // Agent now has no cookies, so /me returns 401
    const agentMeRes = await agent.get('/api/v1/auth/me');
    expect(agentMeRes.status).toBe(401);

    // Old access token still works until expiry (stateless JWT)
    const oldAccessMeRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${COOKIE_NAMES.ACCESS}=${oldAccessToken}`);
    expect(oldAccessMeRes.status).toBe(200);

    // Old refresh token can no longer rotate
    await expect(
      rotateRefreshToken(oldRefreshToken, { ipAddress: '127.0.0.1' }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('rejects logout from a disallowed Origin header via global originCheck', async () => {
    const res = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'https://evil.example.com');

    expect(res.status).toBe(403);
  });
});
