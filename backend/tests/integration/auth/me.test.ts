import { UserRole } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../../src/app.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ROLE_PERMISSIONS } from '../../../src/constants/permissions.js';
import { hashPassword } from '../../../src/services/auth/password.service.js';
import { closeTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

const PASSWORD = 'SavannaHarvest2026!';

function getSetCookies(res: request.Response): string[] {
  const header: unknown = res.headers['set-cookie'];
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? (header as string[]) : [header as string];
}

interface MeBody {
  success: boolean;
  data: {
    user: Record<string, unknown>;
    farm: Record<string, unknown>;
    permissions: string[];
    csrfToken: string;
  };
}

interface RegisterBody {
  success: boolean;
  data: {
    csrfToken: string;
  };
}

describe('GET /api/v1/auth/me (integration)', () => {
  const app = createApp();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('returns 401 when no auth cookies are provided', async () => {
    const res = await request(app).get('/api/v1/auth/me');
    expect(res.status).toBe(401);
    const body = res.body as { success: boolean };
    expect(body.success).toBe(false);
  });

  it('returns user, farm, permissions, and csrfToken after login', async () => {
    const agent = request.agent(app);
    const registerRes = await agent.post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@accrafarms.example',
      password: PASSWORD,
    });
    expect(registerRes.status).toBe(201);
    const registerBody = registerRes.body as RegisterBody;

    const meRes = await agent.get('/api/v1/auth/me');
    const meBody = meRes.body as MeBody;
    expect(meRes.status).toBe(200);
    expect(meBody.success).toBe(true);
    expect(meBody.data.user.email).toBe('ama@accrafarms.example');
    expect(meBody.data.user).not.toHaveProperty('passwordHash');
    expect(meBody.data.farm.name).toBe('Accra Valley Farm');
    expect(meBody.data.permissions).toEqual(ROLE_PERMISSIONS.OWNER);
    expect(meBody.data.csrfToken).toBe(registerBody.data.csrfToken);
  });

  it('excludes cost permissions for WORKER accounts', async () => {
    const farm = await createFarm();
    const passwordHash = await hashPassword(PASSWORD);
    await createUser(farm.id, {
      email: 'worker@accrafarms.example',
      passwordHash,
      role: UserRole.WORKER,
    });

    const agent = request.agent(app);
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'worker@accrafarms.example', password: PASSWORD });
    expect(loginRes.status).toBe(200);

    const meRes = await agent.get('/api/v1/auth/me');
    expect(meRes.status).toBe(200);
    const meBody = meRes.body as MeBody;
    const permissions = meBody.data.permissions;
    expect(permissions).toEqual(ROLE_PERMISSIONS.WORKER);
    expect(permissions).not.toContain('stock:read_costs');
    expect(permissions).not.toContain('expenses:read');
    expect(permissions).not.toContain('sales:read');
    expect(permissions).not.toContain('profit:read');
  });

  it('regenerates and sets fms_csrf cookie when missing from the request', async () => {
    const registerRes = await request(app).post('/api/v1/auth/register').send({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@accrafarms.example',
      password: PASSWORD,
    });
    expect(registerRes.status).toBe(201);

    const registerBody = registerRes.body as RegisterBody;
    const cookieList = getSetCookies(registerRes);
    const accessCookiePair = cookieList
      .find((cookie) => cookie.startsWith(`${COOKIE_NAMES.ACCESS}=`))
      ?.split(';')[0];
    if (!accessCookiePair) {
      throw new Error('Expected access cookie');
    }

    const meRes = await request(app).get('/api/v1/auth/me').set('Cookie', accessCookiePair);
    expect(meRes.status).toBe(200);
    const meBody = meRes.body as MeBody;

    const newCsrfToken = meBody.data.csrfToken;
    expect(typeof newCsrfToken).toBe('string');
    expect(newCsrfToken.length).toBeGreaterThan(20);
    expect(newCsrfToken).not.toBe(registerBody.data.csrfToken);

    const meCookieList = getSetCookies(meRes);
    const newCsrfCookie = meCookieList.find((cookie) => cookie.startsWith(`${COOKIE_NAMES.CSRF}=`));
    expect(newCsrfCookie).toBeDefined();
    expect(newCsrfCookie).toContain(`${COOKIE_NAMES.CSRF}=${newCsrfToken}`);
    expect(newCsrfCookie).not.toContain('HttpOnly');
  });
});
