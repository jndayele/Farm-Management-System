import { UserRole } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { authenticate } from '../../../src/middlewares/authenticate.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';
import { signAccessToken } from '../../../src/services/auth/accessToken.service.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

function createAuthApp(): Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(cookieParser());
  app.get('/me', authenticate, (req, res) => {
    res.json({ success: true, data: req.user });
  });
  app.use(errorHandlerMiddleware);
  return app;
}

function accessCookie(token: string): string {
  return `${COOKIE_NAMES.ACCESS}=${token}`;
}

describe('authenticate middleware (integration)', () => {
  const app = createAuthApp();
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('authenticates a valid access cookie and exposes the database user', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id, { role: UserRole.MANAGER });
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-123',
    });

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: {
        id: user.id,
        farmId: farm.id,
        role: UserRole.MANAGER,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        sessionId: 'session-123',
      },
    });
  });

  it('rejects a missing cookie with a generic 401', async () => {
    const res = await request(app).get('/me');

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or expired session',
      },
    });
  });

  it('rejects a garbage cookie with a generic 401', async () => {
    const res = await request(app).get('/me').set('Cookie', accessCookie('not-a-jwt'));

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or expired session',
      },
    });
  });

  it('rejects an expired token', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);

    vi.useFakeTimers({ toFake: ['Date'] });
    const issuedAt = new Date('2026-01-01T00:00:00.000Z');
    vi.setSystemTime(issuedAt);

    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-expired',
    });

    vi.setSystemTime(new Date(issuedAt.getTime() + 16 * 60 * 1000));

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Invalid or expired session',
      },
    });
  });

  it('rejects an inactive user', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id, { isActive: false });
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-inactive',
    });

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(401);
  });

  it('rejects a token whose user was deleted', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-deleted',
    });

    await prisma.user.delete({ where: { id: user.id } });

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(401);
  });

  it("rejects a token whose fid does not match the user's farm", async () => {
    const farm = await createFarm();
    const otherFarm = await createFarm();
    const user = await createUser(farm.id);
    const token = await signAccessToken({
      userId: user.id,
      farmId: otherFarm.id,
      role: user.role,
      sessionId: 'session-wrong-farm',
    });

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(401);
  });

  it('uses the database role so role changes take effect immediately', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id, { role: UserRole.OWNER });
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: UserRole.OWNER,
      sessionId: 'session-role-change',
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { role: UserRole.WORKER },
    });

    const res = await request(app).get('/me').set('Cookie', accessCookie(token));

    expect(res.status).toBe(200);
    const body = res.body as { data?: { role?: string } };
    expect(body.data?.role).toBe(UserRole.WORKER);
  });

  it('ignores a Bearer Authorization header when the cookie is absent', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-header-only',
    });

    const res = await request(app).get('/me').set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
  });
});
