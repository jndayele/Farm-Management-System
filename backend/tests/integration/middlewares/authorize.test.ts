import { UserRole } from '@prisma/client';
import cookieParser from 'cookie-parser';
import express, { type Express } from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { authenticate } from '../../../src/middlewares/authenticate.js';
import { requireAnyPermission, requirePermission } from '../../../src/middlewares/authorize.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';
import { signAccessToken } from '../../../src/services/auth/accessToken.service.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

function createAuthorizeApp(): Express {
  const app = express();
  app.use(requestIdMiddleware);
  app.use(cookieParser());
  app.get('/protected', authenticate, requirePermission('farm:update'), (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.get(
    '/any',
    authenticate,
    requireAnyPermission('farm:update', 'tasks:read_own'),
    (_req, res) => {
      res.json({ success: true, data: { ok: true } });
    },
  );
  app.get(
    '/any-denied',
    authenticate,
    requireAnyPermission('farm:update', 'audit:read'),
    (_req, res) => {
      res.json({ success: true, data: { ok: true } });
    },
  );
  app.get('/unauthenticated-protected', requirePermission('farm:read'), (_req, res) => {
    res.json({ success: true, data: { ok: true } });
  });
  app.use(errorHandlerMiddleware);
  return app;
}

function accessCookie(token: string): string {
  return `${COOKIE_NAMES.ACCESS}=${token}`;
}

describe('authorize middleware (integration)', () => {
  const app = createAuthorizeApp();
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('allows a user with the required permission', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id, { role: UserRole.OWNER });
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-1',
    });

    const res = await request(app).get('/protected').set('Cookie', accessCookie(token));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true, data: { ok: true } });
  });

  it('forbids access and writes a PERMISSION_DENIED audit row on denial', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id, { role: UserRole.WORKER });
    const token = await signAccessToken({
      userId: user.id,
      farmId: farm.id,
      role: user.role,
      sessionId: 'session-2',
    });

    const res = await request(app)
      .get('/protected')
      .set('Cookie', accessCookie(token))
      .set('X-Request-Id', 'req-denied-01');

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.FORBIDDEN,
        message: 'You do not have permission to perform this action',
        requestId: 'req-denied-01',
      },
    });

    const audit = await prisma.auditLog.findFirstOrThrow({
      where: {
        farmId: farm.id,
        userId: user.id,
        action: AUDIT_ACTIONS.PERMISSION_DENIED,
      },
    });
    expect(audit.entityType).toBe('permission');
    expect(audit.metadata).toEqual({
      permissions: ['farm:update'],
      method: 'GET',
      path: '/protected',
    });
    expect(audit.requestId).toBe('req-denied-01');
  });

  it('returns 401 when the request is not authenticated', async () => {
    const withoutAuth = await request(app).get('/protected');
    expect(withoutAuth.status).toBe(401);

    const missingUser = await request(app).get('/unauthenticated-protected');
    expect(missingUser.status).toBe(401);
    expect(missingUser.body).toMatchObject({
      success: false,
      error: {
        code: ERROR_CODES.UNAUTHORIZED,
      },
    });
  });

  it('allows requireAnyPermission when at least one permission is granted', async () => {
    const farm = await createFarm();
    const worker = await createUser(farm.id, { role: UserRole.WORKER });
    const workerToken = await signAccessToken({
      userId: worker.id,
      farmId: farm.id,
      role: worker.role,
      sessionId: 'session-worker',
    });

    const allowed = await request(app).get('/any').set('Cookie', accessCookie(workerToken));
    expect(allowed.status).toBe(200);

    const denied = await request(app).get('/any-denied').set('Cookie', accessCookie(workerToken));
    expect(denied.status).toBe(403);

    const deniedAudit = await prisma.auditLog.findFirstOrThrow({
      where: {
        farmId: farm.id,
        userId: worker.id,
        action: AUDIT_ACTIONS.PERMISSION_DENIED,
      },
    });
    expect(deniedAudit.metadata).toEqual({
      permissions: ['farm:update', 'audit:read'],
      method: 'GET',
      path: '/any-denied',
    });
  });
});
