import SwaggerParser from '@apidevtools/swagger-parser';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../../src/app.js';
import { generateOpenApiDocument } from '../../../src/config/openapi.js';
import { getEnv, resetEnvCache } from '../../../src/config/env.js';
import { AUDIT_ACTIONS } from '../../../src/constants/auditActions.js';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { notFoundMiddleware } from '../../../src/middlewares/notFound.js';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';
import { createAuthRouter } from '../../../src/routes/auth.routes.js';
import { sha256Hex } from '../../../src/utils/crypto.js';
import { buildPasswordResetUrl } from '../../../src/utils/links.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

interface PasswordResetEmailArgs {
  to: string;
  firstName: string;
  token: string;
}

interface PasswordChangedEmailArgs {
  to: string;
  firstName: string;
}

const sendPasswordResetEmailMock =
  vi.fn<(input: PasswordResetEmailArgs) => Promise<{ id?: string }>>();
const sendPasswordChangedEmailMock =
  vi.fn<(input: PasswordChangedEmailArgs) => Promise<{ id?: string }>>();

vi.mock('../../../src/services/email/email.service.js', () => ({
  getEmailService: () => ({
    sendPasswordResetEmail: sendPasswordResetEmailMock,
    sendPasswordChangedEmail: sendPasswordChangedEmailMock,
  }),
}));

const OLD_PASSWORD = 'SavannaHarvest2026!';
const NEW_PASSWORD = 'GoldenCocoaSeason2027!';
const EMAIL = 'ama@accrafarms.example';
const FORGOT_MESSAGE = 'If an account exists for that email, a reset link has been sent.';
const RESET_MESSAGE = 'Password has been reset. Please log in.';
const INVALID_RESET_MESSAGE = 'Invalid or expired reset link';

interface AuthBody {
  success: boolean;
  data: {
    user: { id: string };
    farm: { id: string };
    csrfToken: string;
  };
}

interface ErrorBody {
  success: boolean;
  error: {
    code: string;
    message: string;
    details?: Array<{ path?: string; message: string }>;
    requestId: string;
  };
}

describe('POST /api/v1/auth/forgot-password and reset-password (integration)', () => {
  const app = createApp();
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
    sendPasswordResetEmailMock.mockReset();
    sendPasswordResetEmailMock.mockResolvedValue({ id: 'mock-reset-email' });
    sendPasswordChangedEmailMock.mockReset();
    sendPasswordChangedEmailMock.mockResolvedValue({ id: 'mock-changed-email' });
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
      password: OLD_PASSWORD,
    });
    expect(res.status).toBe(201);
    const body = res.body as AuthBody;
    return { userId: body.data.user.id, farmId: body.data.farm.id };
  }

  function forgot(email: string) {
    return request(app).post('/api/v1/auth/forgot-password').send({ email });
  }

  function reset(token: string, newPassword: string, requestId = 'reset-request-id') {
    return request(app)
      .post('/api/v1/auth/reset-password')
      .set('X-Request-Id', requestId)
      .send({ token, newPassword });
  }

  function getLastResetEmail(): PasswordResetEmailArgs {
    const call = sendPasswordResetEmailMock.mock.calls.at(-1);
    if (call === undefined) {
      throw new Error('Expected sendPasswordResetEmail to have been called');
    }
    return call[0];
  }

  async function requestResetToken(): Promise<string> {
    const res = await forgot(EMAIL);
    expect(res.status).toBe(202);
    return getLastResetEmail().token;
  }

  describe('forgot-password', () => {
    it('returns byte-for-byte identical 202 responses for active, unknown, and inactive emails', async () => {
      const { userId } = await registerOwner();
      const farm = await createFarm();
      await createUser(farm.id, { email: 'inactive@accrafarms.example', isActive: false });

      const activeRes = await forgot(EMAIL);
      const unknownRes = await forgot('nobody@accrafarms.example');
      const inactiveRes = await forgot('inactive@accrafarms.example');

      expect(activeRes.status).toBe(202);
      expect(unknownRes.status).toBe(202);
      expect(inactiveRes.status).toBe(202);
      expect(activeRes.body).toEqual({
        success: true,
        data: { message: FORGOT_MESSAGE },
      });
      expect(unknownRes.text).toBe(activeRes.text);
      expect(inactiveRes.text).toBe(activeRes.text);

      const audits = await prisma.auditLog.findMany({
        where: { action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED },
      });
      expect(audits).toHaveLength(1);
      expect(audits[0]?.userId).toBe(userId);

      const tokens = await prisma.passwordResetToken.findMany();
      expect(tokens).toHaveLength(1);
      expect(tokens[0]?.userId).toBe(userId);
      expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(1);
    });

    it('creates exactly one hashed token row and emails the raw token link', async () => {
      const { userId, farmId } = await registerOwner();
      const before = Date.now();

      const res = await forgot(`  ${EMAIL.toUpperCase()}  `);
      const after = Date.now();

      expect(res.status).toBe(202);
      const rows = await prisma.passwordResetToken.findMany();
      expect(rows).toHaveLength(1);
      const row = rows[0];
      expect(row?.farmId).toBe(farmId);
      expect(row?.userId).toBe(userId);
      expect(row?.usedAt).toBeNull();
      expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);

      expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(1);
      const sent = getLastResetEmail();
      expect(sent.to).toBe(EMAIL);
      expect(sent.firstName).toBe('Ama');
      expect(sent.token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(row?.tokenHash).toBe(sha256Hex(sent.token));
      expect(JSON.stringify(row)).not.toContain(sent.token);

      const link = buildPasswordResetUrl(sent.token);
      expect(link).toBe(`${getEnv().FRONTEND_URL}/reset-password?token=${sent.token}`);

      const ttlMs = getEnv().PASSWORD_RESET_TTL_MINUTES * 60 * 1000;
      expect(row?.expiresAt.getTime()).toBeGreaterThanOrEqual(before + ttlMs);
      expect(row?.expiresAt.getTime()).toBeLessThanOrEqual(after + ttlMs);

      const audits = await prisma.auditLog.findMany({
        where: { userId, action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED },
      });
      expect(audits).toHaveLength(1);
      expect(JSON.stringify(audits[0])).not.toContain(sent.token);
      expect(JSON.stringify(audits[0])).not.toContain(EMAIL);
    });

    it('skips silently when a reset token was created less than 60 seconds ago', async () => {
      await registerOwner();

      const firstRes = await forgot(EMAIL);
      const secondRes = await forgot(EMAIL);

      expect(firstRes.status).toBe(202);
      expect(secondRes.status).toBe(202);
      expect(secondRes.text).toBe(firstRes.text);
      expect(await prisma.passwordResetToken.count()).toBe(1);
      expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(1);
      expect(
        await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED } }),
      ).toBe(1);
    });

    it('deletes older unused unexpired tokens after the cooldown and issues a new token', async () => {
      const { userId, farmId } = await registerOwner();
      await forgot(EMAIL);
      const firstRow = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId } });
      const firstSent = getLastResetEmail();
      const oldCreatedAt = new Date(Date.now() - 61_000);

      await prisma.passwordResetToken.update({
        where: { id: firstRow.id },
        data: { createdAt: oldCreatedAt },
      });
      await prisma.passwordResetToken.create({
        data: {
          farmId,
          userId,
          tokenHash: sha256Hex('another_old_reset_token_value_12345'),
          expiresAt: new Date(Date.now() + 3600_000),
          createdAt: oldCreatedAt,
        },
      });

      const res = await forgot(EMAIL);

      expect(res.status).toBe(202);
      const rows = await prisma.passwordResetToken.findMany({ where: { userId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]?.id).not.toBe(firstRow.id);
      expect(rows[0]?.tokenHash).not.toBe(firstRow.tokenHash);
      expect(sendPasswordResetEmailMock).toHaveBeenCalledTimes(2);
      const secondSent = getLastResetEmail();
      expect(secondSent.token).not.toBe(firstSent.token);
      expect(rows[0]?.tokenHash).toBe(sha256Hex(secondSent.token));
      expect(
        await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED } }),
      ).toBe(2);
    });

    it('does not wait for a slow email send', async () => {
      await registerOwner();
      let slowTimer: ReturnType<typeof setTimeout> | undefined;
      let resolveSlow: ((value: { id?: string }) => void) | undefined;
      sendPasswordResetEmailMock.mockImplementationOnce(
        () =>
          new Promise<{ id?: string }>((resolve) => {
            resolveSlow = resolve;
            slowTimer = setTimeout(() => {
              resolve({});
            }, 2000);
          }),
      );

      const start = Date.now();
      const res = await forgot(EMAIL);
      const elapsedMs = Date.now() - start;

      expect(res.status).toBe(202);
      expect(elapsedMs).toBeLessThan(1000);

      if (slowTimer !== undefined) {
        clearTimeout(slowTimer);
      }
      resolveSlow?.({});
    });

    it('keeps the same 202 response when sending the email fails', async () => {
      await registerOwner();
      sendPasswordResetEmailMock.mockRejectedValueOnce(new Error('SMTP outage'));

      const res = await forgot(EMAIL);

      expect(res.status).toBe(202);
      expect(res.body).toEqual({ success: true, data: { message: FORGOT_MESSAGE } });
      expect(await prisma.passwordResetToken.count()).toBe(1);
      expect(
        await prisma.auditLog.count({ where: { action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED } }),
      ).toBe(1);
    });

    it('returns 422 for invalid email and extra keys', async () => {
      const invalidEmail = await forgot('not-an-email');
      expect(invalidEmail.status).toBe(422);
      expect((invalidEmail.body as ErrorBody).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

      const extraKeys = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: EMAIL, extra: true });
      expect(extraKeys.status).toBe(422);
      expect((extraKeys.body as ErrorBody).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
      expect(sendPasswordResetEmailMock).not.toHaveBeenCalled();
    });
  });

  describe('reset-password', () => {
    it('resets the password, claims the token, revokes all sessions, clears lockout, audits, emails, and sets no cookies', async () => {
      const { userId, farmId } = await registerOwner();
      const agent = request.agent(app);
      const loginRes = await agent
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: OLD_PASSWORD });
      expect(loginRes.status).toBe(200);
      const csrfToken = (loginRes.body as AuthBody).data.csrfToken;

      const token = await requestResetToken();
      await prisma.user.update({
        where: { id: userId },
        data: {
          failedLoginAttempts: 4,
          lockedUntil: new Date(Date.now() + 60_000),
        },
      });
      await prisma.passwordResetToken.create({
        data: {
          farmId,
          userId,
          tokenHash: sha256Hex('extra_reset_token_value_1234567890'),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });

      const res = await reset(token, NEW_PASSWORD, 'successful-reset-request-id');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ success: true, data: { message: RESET_MESSAGE } });
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.text).not.toContain(token);
      expect(res.text).not.toContain(NEW_PASSWORD);
      expect(res.text).not.toContain(EMAIL);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(user.passwordChangedAt).not.toBeNull();
      expect(user.failedLoginAttempts).toBe(0);
      expect(user.lockedUntil).toBeNull();

      const tokenRows = await prisma.passwordResetToken.findMany({ where: { userId } });
      expect(tokenRows).toHaveLength(1);
      expect(tokenRows[0]?.tokenHash).toBe(sha256Hex(token));
      expect(tokenRows[0]?.usedAt).not.toBeNull();

      const refreshAfterReset = await agent
        .post('/api/v1/auth/refresh')
        .set('X-CSRF-Token', csrfToken);
      expect(refreshAfterReset.status).toBe(401);

      const oldLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: OLD_PASSWORD });
      expect(oldLogin.status).toBe(401);

      const newLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: NEW_PASSWORD });
      expect(newLogin.status).toBe(200);

      const completedAudits = await prisma.auditLog.findMany({
        where: { userId, action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED },
      });
      expect(completedAudits).toHaveLength(1);
      const serializedAudit = JSON.stringify(completedAudits[0]);
      expect(serializedAudit).not.toContain(token);
      expect(serializedAudit).not.toContain(NEW_PASSWORD);
      expect(serializedAudit).not.toContain(OLD_PASSWORD);

      expect(sendPasswordChangedEmailMock).toHaveBeenCalledTimes(1);
      expect(sendPasswordChangedEmailMock).toHaveBeenCalledWith({
        to: EMAIL,
        firstName: 'Ama',
      });

      const secondUse = await reset(token, 'AnotherStrongPassword2028!', 'second-use-request-id');
      expect(secondUse.status).toBe(400);
      expect((secondUse.body as ErrorBody).error.message).toBe(INVALID_RESET_MESSAGE);

      const stillNewLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: NEW_PASSWORD });
      expect(stillNewLogin.status).toBe(200);
    });

    it('returns the identical generic 400 body for unknown, expired, inactive-user, and used tokens', async () => {
      const { userId } = await registerOwner();
      const token = await requestResetToken();
      const requestId = 'identical-failure-request-id';
      const unknownToken = 'unknown_reset_token_value_1234567890';

      const unknownRes = await reset(unknownToken, NEW_PASSWORD, requestId);
      expect(unknownRes.status).toBe(400);
      const unknownBody = unknownRes.body as ErrorBody;
      expect(unknownBody.error.code).toBe(ERROR_CODES.BAD_REQUEST);
      expect(unknownBody.error.message).toBe(INVALID_RESET_MESSAGE);

      await prisma.passwordResetToken.updateMany({
        where: { userId },
        data: { expiresAt: new Date(Date.now() - 60_000) },
      });
      const expiredRes = await reset(token, NEW_PASSWORD, requestId);
      expect(expiredRes.status).toBe(400);
      expect(expiredRes.text).toBe(unknownRes.text);

      await prisma.passwordResetToken.updateMany({
        where: { userId },
        data: { expiresAt: new Date(Date.now() + 3600_000) },
      });
      await prisma.user.update({ where: { id: userId }, data: { isActive: false } });
      const inactiveRes = await reset(token, NEW_PASSWORD, requestId);
      expect(inactiveRes.status).toBe(400);
      expect(inactiveRes.text).toBe(unknownRes.text);

      await prisma.user.update({ where: { id: userId }, data: { isActive: true } });
      const usedRes = await reset(token, NEW_PASSWORD, 'first-successful-reset-id');
      expect(usedRes.status).toBe(200);
      expect(usedRes.body).toEqual({ success: true, data: { message: RESET_MESSAGE } });

      const reusedRes = await reset(token, NEW_PASSWORD, requestId);
      expect(reusedRes.status).toBe(400);
      expect(reusedRes.text).toBe(unknownRes.text);
    });

    it('rejects weak or common passwords with 422 without consuming the token', async () => {
      const { userId } = await registerOwner();
      const token = await requestResetToken();

      for (const [label, candidate] of [
        ['weak', 'short1'],
        ['common', 'password123'],
      ] as const) {
        const res = await reset(token, candidate, `weak-${label}-request-id`);
        expect(res.status).toBe(422);
        const body = res.body as ErrorBody;
        expect(body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
        expect(body.error.details?.some((detail) => detail.path?.endsWith('newPassword'))).toBe(
          true,
        );

        const row = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId } });
        expect(row.usedAt).toBeNull();
      }

      const successRes = await reset(token, NEW_PASSWORD, 'after-policy-failure-id');
      expect(successRes.status).toBe(200);
      expect(sendPasswordChangedEmailMock).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['too short', 'short-token'],
      ['too long', 'a'.repeat(201)],
      ['invalid characters', 'reset_token_with_$invalid_chars_12345'],
      ['contains spaces', 'reset token with spaces 12345'],
    ])('returns 422 for token format violation: %s', async (_label, token) => {
      const res = await reset(token, NEW_PASSWORD, 'token-format-request-id');
      expect(res.status).toBe(422);
      expect((res.body as ErrorBody).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    });

    it('returns 422 when the token is missing or extra keys are present', async () => {
      const missingToken = await reset('', NEW_PASSWORD, 'missing-token-request-id');
      expect(missingToken.status).toBe(422);

      const extraKeys = await request(app).post('/api/v1/auth/reset-password').send({
        token: 'valid_looking_reset_token_1234567890',
        newPassword: NEW_PASSWORD,
        userId: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a10',
      });
      expect(extraKeys.status).toBe(422);
      expect((extraKeys.body as ErrorBody).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    });

    it('unlocks a locked account after a successful reset', async () => {
      const { userId } = await registerOwner();
      await prisma.user.update({
        where: { id: userId },
        data: {
          failedLoginAttempts: getEnv().LOGIN_MAX_FAILED_ATTEMPTS,
          lockedUntil: new Date(Date.now() + 15 * 60 * 1000),
        },
      });

      const lockedLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: OLD_PASSWORD });
      expect(lockedLogin.status).toBe(429);

      const token = await requestResetToken();
      const res = await reset(token, NEW_PASSWORD, 'unlock-request-id');
      expect(res.status).toBe(200);

      const updated = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      expect(updated.failedLoginAttempts).toBe(0);
      expect(updated.lockedUntil).toBeNull();

      const unlockedLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: EMAIL, password: NEW_PASSWORD });
      expect(unlockedLogin.status).toBe(200);
    });

    it('still succeeds when the password-changed notice email fails', async () => {
      await registerOwner();
      const token = await requestResetToken();
      sendPasswordChangedEmailMock.mockRejectedValueOnce(new Error('SMTP outage'));

      const res = await reset(token, NEW_PASSWORD, 'email-failure-request-id');

      expect(res.status).toBe(200);
      expect(sendPasswordChangedEmailMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('rate limiting', () => {
    it('returns 429 on both endpoints when the tiny test auth limit is exceeded', async () => {
      const originalMax = process.env['AUTH_RATE_LIMIT_MAX'];
      process.env['AUTH_RATE_LIMIT_MAX'] = '1';
      resetEnvCache();

      try {
        const limitedApp = express();
        limitedApp.use(requestIdMiddleware);
        limitedApp.use(express.json());
        limitedApp.use('/api/v1/auth', createAuthRouter());
        limitedApp.use(notFoundMiddleware);
        limitedApp.use(errorHandlerMiddleware);

        const firstForgot = await request(limitedApp)
          .post('/api/v1/auth/forgot-password')
          .send({ email: 'nobody@accrafarms.example' });
        expect(firstForgot.status).toBe(202);
        const limitedForgot = await request(limitedApp)
          .post('/api/v1/auth/forgot-password')
          .send({ email: 'nobody@accrafarms.example' });
        expect(limitedForgot.status).toBe(429);
        expect((limitedForgot.body as ErrorBody).error.code).toBe(ERROR_CODES.RATE_LIMITED);

        const firstReset = await request(limitedApp).post('/api/v1/auth/reset-password').send({
          token: 'unknown_reset_token_value_1234567890',
          newPassword: NEW_PASSWORD,
        });
        expect(firstReset.status).toBe(400);
        const limitedReset = await request(limitedApp).post('/api/v1/auth/reset-password').send({
          token: 'unknown_reset_token_value_1234567890',
          newPassword: NEW_PASSWORD,
        });
        expect(limitedReset.status).toBe(429);
        expect((limitedReset.body as ErrorBody).error.code).toBe(ERROR_CODES.RATE_LIMITED);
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

  describe('OpenAPI', () => {
    it('validates the generated document and contains both password reset paths', async () => {
      const doc = generateOpenApiDocument();
      const cloned = structuredClone(doc) as unknown as Parameters<
        typeof SwaggerParser.validate
      >[0];
      const validated = await SwaggerParser.validate(cloned);

      expect(validated.paths).toHaveProperty('/api/v1/auth/forgot-password');
      expect(validated.paths).toHaveProperty('/api/v1/auth/reset-password');

      const forgotOp = doc.paths?.['/api/v1/auth/forgot-password']?.post;
      const resetOp = doc.paths?.['/api/v1/auth/reset-password']?.post;
      expect(forgotOp?.responses).toHaveProperty('202');
      expect(resetOp?.responses).toHaveProperty('200');
      expect(resetOp?.responses).toHaveProperty('400');
      expect(resetOp?.description).toContain('single-use');
    });
  });
});
