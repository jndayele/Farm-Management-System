import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';

const PASSWORD = 'SavannaHarvest2026!';
const EMAIL = 'ama@accrafarms.example';

interface AuthBody {
  data: {
    user: { id: string };
    csrfToken: string;
  };
}

function getSetCookies(res: request.Response): string[] {
  const header: unknown = res.headers['set-cookie'];
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? (header as string[]) : [header as string];
}

describe('POST /api/v1/auth/logout-all (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('returns 401 without a session and 403 without a CSRF header', async () => {
    const noAuth = await request(app).post('/api/v1/auth/logout-all');
    expect(noAuth.status).toBe(401);

    const agent = request.agent(app);
    const registerRes = await agent.post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: EMAIL,
      password: PASSWORD,
    });
    expect(registerRes.status).toBe(201);

    const noCsrf = await agent.post('/api/v1/auth/logout-all');
    expect(noCsrf.status).toBe(403);
  });

  it('revokes all refresh families across agents, clears cookies, and audits LOGOUT_ALL', async () => {
    const agentOne = request.agent(app);
    const registerRes = await agentOne.post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: EMAIL,
      password: PASSWORD,
    });
    expect(registerRes.status).toBe(201);
    const regBody = registerRes.body as AuthBody;
    const csrfOne = regBody.data.csrfToken;
    const userId = regBody.data.user.id;

    const agentTwo = request.agent(app);
    const loginRes = await agentTwo
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    expect(loginRes.status).toBe(200);
    const csrfTwo = (loginRes.body as AuthBody).data.csrfToken;

    const logoutAllRes = await agentOne
      .post('/api/v1/auth/logout-all')
      .set('X-CSRF-Token', csrfOne);
    expect(logoutAllRes.status).toBe(204);

    const cleared = getSetCookies(logoutAllRes);
    expect(cleared.some((c) => c.startsWith(`${COOKIE_NAMES.ACCESS}=;`))).toBe(true);
    expect(cleared.some((c) => c.startsWith(`${COOKIE_NAMES.REFRESH}=;`))).toBe(true);
    expect(cleared.some((c) => c.startsWith(`${COOKIE_NAMES.CSRF}=;`))).toBe(true);

    // Second logged-in agent can no longer refresh
    const refreshTwo = await agentTwo.post('/api/v1/auth/refresh').set('X-CSRF-Token', csrfTwo);
    expect(refreshTwo.status).toBe(401);

    const prisma = getTestPrisma();
    const activeTokens = await prisma.refreshToken.count({
      where: { userId, revokedAt: null },
    });
    expect(activeTokens).toBe(0);

    const audits = await prisma.auditLog.findMany({
      where: { userId, action: AUDIT_ACTIONS.LOGOUT_ALL },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]?.metadata).toMatchObject({ revokedCount: 2 });
  });
});
