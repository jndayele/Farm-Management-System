import { afterEach, describe, expect, it, vi } from 'vitest';
import * as database from '../../../../src/config/database.js';
import * as envModule from '../../../../src/config/env.js';
import * as tenantDatabase from '../../../../src/config/tenantDatabase.js';
import { AUDIT_ACTIONS } from '../../../../src/constants/auditActions.js';
import * as passwordResetService from '../../../../src/services/auth/passwordReset.service.js';
import * as passwordService from '../../../../src/services/auth/password.service.js';
import * as auditService from '../../../../src/services/audit.service.js';
import * as emailService from '../../../../src/services/email/email.service.js';
import { sha256Hex } from '../../../../src/utils/crypto.js';
import { BadRequestError, ValidationError } from '../../../../src/utils/errors.js';
import type { RequestContext } from '../../../../src/utils/requestContext.js';

const loggerWarnMock = vi.hoisted(() => vi.fn());

vi.mock('../../../../src/config/logger.js', () => ({
  createLogger: () => ({ warn: loggerWarnMock }),
}));

interface PasswordResetEmailArgs {
  to: string;
  firstName: string;
  token: string;
}

interface PasswordChangedEmailArgs {
  to: string;
  firstName: string;
}

const FARM_ID = '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a00';
const USER_ID = '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a10';
const TOKEN_ID = '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a20';
const NOW = new Date('2026-12-24T12:00:00.000Z');
const RAW_TOKEN = 'raw_reset_token_value_for_unit_tests';
const NEW_PASSWORD = 'GoldenCocoaSeason2027!';
const CONTEXT: RequestContext = {
  ipAddress: '127.0.0.1',
  userAgent: 'vitest-agent',
  requestId: 'req-unit-1',
};

const ACTIVE_USER = {
  id: USER_ID,
  farmId: FARM_ID,
  email: 'ama@accrafarms.example',
  firstName: 'Ama',
  isActive: true,
};

const VALID_TOKEN_ROW = {
  id: TOKEN_ID,
  farmId: FARM_ID,
  userId: USER_ID,
  expiresAt: new Date(NOW.getTime() + 60 * 60 * 1000),
  usedAt: null,
  user: {
    id: USER_ID,
    farmId: FARM_ID,
    email: 'ama@accrafarms.example',
    firstName: 'Ama',
    lastName: 'Mensah',
    isActive: true,
  },
};

function mockEmailService() {
  const sendPasswordResetEmail = vi
    .fn<(input: PasswordResetEmailArgs) => Promise<{ id?: string }>>()
    .mockResolvedValue({ id: 'reset-email-id' });
  const sendPasswordChangedEmail = vi
    .fn<(input: PasswordChangedEmailArgs) => Promise<{ id?: string }>>()
    .mockResolvedValue({ id: 'changed-email-id' });

  vi.spyOn(emailService, 'getEmailService').mockReturnValue({
    sendPasswordResetEmail,
    sendPasswordChangedEmail,
  } as unknown as ReturnType<typeof emailService.getEmailService>);

  return { sendPasswordResetEmail, sendPasswordChangedEmail };
}

function mockTenantTransaction(tx: Record<string, unknown>) {
  const transaction = vi.fn(
    async (callback: (client: Record<string, unknown>) => Promise<unknown>) => callback(tx),
  );
  vi.spyOn(tenantDatabase, 'tenantDb').mockReturnValue({
    $transaction: transaction,
  } as unknown as ReturnType<typeof tenantDatabase.tenantDb>);
  return transaction;
}

function mockPrismaRequestReset(options: {
  user: typeof ACTIVE_USER | null;
  latestToken?: { createdAt: Date } | null;
}) {
  const userFindFirst = vi.fn().mockResolvedValue(options.user);
  const tokenFindFirst = vi.fn().mockResolvedValue(options.latestToken ?? null);
  const prismaMock = {
    user: { findFirst: userFindFirst },
    passwordResetToken: { findFirst: tokenFindFirst },
  } as unknown as ReturnType<typeof database.getPrisma>;
  vi.spyOn(database, 'getPrisma').mockReturnValue(prismaMock);
  return { userFindFirst, tokenFindFirst, prismaMock };
}

function mockPrismaCompleteReset(tokenRow: typeof VALID_TOKEN_ROW | null) {
  const findUnique = vi.fn().mockResolvedValue(tokenRow);
  const prismaMock = {
    passwordResetToken: { findUnique },
  } as unknown as ReturnType<typeof database.getPrisma>;
  vi.spyOn(database, 'getPrisma').mockReturnValue(prismaMock);
  return { findUnique, prismaMock };
}

describe('passwordReset.service (unit)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    loggerWarnMock.mockReset();
  });

  it('computes cooldown boundaries and token expiry from the TTL', () => {
    expect(passwordResetService.RESET_COOLDOWN_MS).toBe(60_000);
    expect(passwordResetService.isWithinResetCooldown(NOW, NOW)).toBe(true);
    expect(
      passwordResetService.isWithinResetCooldown(
        new Date(NOW.getTime() - passwordResetService.RESET_COOLDOWN_MS + 1),
        NOW,
      ),
    ).toBe(true);
    expect(
      passwordResetService.isWithinResetCooldown(
        new Date(NOW.getTime() - passwordResetService.RESET_COOLDOWN_MS),
        NOW,
      ),
    ).toBe(false);
    expect(
      passwordResetService.isWithinResetCooldown(
        new Date(NOW.getTime() - passwordResetService.RESET_COOLDOWN_MS - 1),
        NOW,
      ),
    ).toBe(false);
    expect(passwordResetService.isWithinResetCooldown(new Date(NOW.getTime() + 1), NOW)).toBe(true);

    expect(passwordResetService.getResetExpiry(NOW, 0).toISOString()).toBe(NOW.toISOString());
    expect(passwordResetService.getResetExpiry(NOW, 60).toISOString()).toBe(
      '2026-12-24T13:00:00.000Z',
    );
  });

  it('returns early without side effects for unknown or inactive users', async () => {
    const auditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const tenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');
    const email = mockEmailService();

    mockPrismaRequestReset({ user: null });
    await passwordResetService.requestReset({ email: 'nobody@example.com' }, CONTEXT);
    expect(tenantSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
    expect(email.sendPasswordResetEmail).not.toHaveBeenCalled();

    vi.restoreAllMocks();
    const restoredAuditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const restoredTenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');
    const restoredEmail = mockEmailService();
    const { tokenFindFirst } = mockPrismaRequestReset({
      user: { ...ACTIVE_USER, isActive: false },
    });

    await passwordResetService.requestReset({ email: 'inactive@example.com' }, CONTEXT);
    expect(tokenFindFirst).not.toHaveBeenCalled();
    expect(restoredTenantSpy).not.toHaveBeenCalled();
    expect(restoredAuditSpy).not.toHaveBeenCalled();
    expect(restoredEmail.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('skips silently while the latest reset token is inside the 60-second cooldown', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const auditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const tenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');
    const email = mockEmailService();
    const { userFindFirst, tokenFindFirst } = mockPrismaRequestReset({
      user: ACTIVE_USER,
      latestToken: {
        createdAt: new Date(NOW.getTime() - passwordResetService.RESET_COOLDOWN_MS + 1),
      },
    });

    await passwordResetService.requestReset(
      { email: `  ${ACTIVE_USER.email.toUpperCase()}  ` },
      CONTEXT,
    );

    expect(userFindFirst).toHaveBeenCalledWith({
      where: { email: { equals: ACTIVE_USER.email, mode: 'insensitive' } },
      select: { id: true, farmId: true, email: true, firstName: true, isActive: true },
    });
    expect(tokenFindFirst).toHaveBeenCalledWith({
      where: { userId: USER_ID },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true },
    });
    expect(tenantSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
    expect(email.sendPasswordResetEmail).not.toHaveBeenCalled();
  });

  it('deletes older unused unexpired tokens, stores only the hash, audits, and emails outside cooldown', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const ttlMinutes = envModule.getEnv().PASSWORD_RESET_TTL_MINUTES;
    const expectedExpiry = new Date(NOW.getTime() + ttlMinutes * 60 * 1000);
    const auditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const email = mockEmailService();
    const tx = {
      passwordResetToken: {
        deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
        create: vi.fn().mockResolvedValue({}),
      },
    };
    const transaction = mockTenantTransaction(tx);
    mockPrismaRequestReset({
      user: ACTIVE_USER,
      latestToken: {
        createdAt: new Date(NOW.getTime() - passwordResetService.RESET_COOLDOWN_MS),
      },
    });

    await passwordResetService.requestReset({ email: ACTIVE_USER.email }, CONTEXT);

    expect(tenantDatabase.tenantDb).toHaveBeenCalledWith(FARM_ID);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: {
        userId: USER_ID,
        usedAt: null,
        expiresAt: { gt: NOW },
      },
    });

    const createCall = tx.passwordResetToken.create.mock.calls[0]?.[0] as
      | {
          data: {
            farmId: string;
            userId: string;
            tokenHash: string;
            expiresAt: Date;
          };
        }
      | undefined;
    expect(createCall).toBeDefined();
    if (createCall === undefined) {
      throw new Error('Expected passwordResetToken.create to be called');
    }

    expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(1);
    const sent = email.sendPasswordResetEmail.mock.calls[0]?.[0];
    expect(sent).toBeDefined();
    if (sent === undefined) {
      throw new Error('Expected sendPasswordResetEmail to be called');
    }

    expect(sent).toEqual({
      to: ACTIVE_USER.email,
      firstName: ACTIVE_USER.firstName,
      token: expect.stringMatching(/^[A-Za-z0-9_-]+$/) as string,
    });
    expect(createCall.data).toEqual({
      farmId: FARM_ID,
      userId: USER_ID,
      tokenHash: sha256Hex(sent.token),
      expiresAt: expectedExpiry,
    });
    expect(JSON.stringify(createCall.data)).not.toContain(sent.token);
    expect(sent.token).not.toBe(createCall.data.tokenHash);

    expect(auditSpy).toHaveBeenCalledWith({
      action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
      farmId: FARM_ID,
      userId: USER_ID,
      entityType: 'User',
      entityId: USER_ID,
      metadata: { expiresAt: expectedExpiry.toISOString() },
      context: CONTEXT,
    });
  });

  it('logs a warning without the email address when the reset email rejects or throws synchronously', async () => {
    const auditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const tx = {
      passwordResetToken: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        create: vi.fn().mockResolvedValue({}),
      },
    };
    mockTenantTransaction(tx);
    mockPrismaRequestReset({ user: ACTIVE_USER, latestToken: null });

    const rejectingEmail = vi
      .fn<(input: PasswordResetEmailArgs) => Promise<{ id?: string }>>()
      .mockRejectedValue(new Error('SMTP outage'));
    vi.spyOn(emailService, 'getEmailService').mockReturnValue({
      sendPasswordResetEmail: rejectingEmail,
      sendPasswordChangedEmail: vi.fn(),
    } as unknown as ReturnType<typeof emailService.getEmailService>);

    await passwordResetService.requestReset({ email: ACTIVE_USER.email }, CONTEXT);
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(auditSpy).toHaveBeenCalledTimes(1);
    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    const warnArgs = loggerWarnMock.mock.calls[0] as unknown[];
    expect(warnArgs[1]).toBe('Failed to send password reset email');
    expect(JSON.stringify(warnArgs)).not.toContain(ACTIVE_USER.email);

    loggerWarnMock.mockReset();
    vi.spyOn(emailService, 'getEmailService').mockImplementation(() => {
      throw new Error('Email provider misconfigured');
    });

    await passwordResetService.requestReset({ email: ACTIVE_USER.email }, CONTEXT);

    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    const syncWarnArgs = loggerWarnMock.mock.calls[0] as unknown[];
    expect(syncWarnArgs[1]).toBe('Failed to send password reset email');
    expect(JSON.stringify(syncWarnArgs)).not.toContain(ACTIVE_USER.email);
  });

  it('rejects unknown, used, expired, and inactive-user reset tokens with the same 400 error', async () => {
    const tokenHash = sha256Hex(RAW_TOKEN);
    const invalidRows = [
      ['unknown', null],
      ['already used', { ...VALID_TOKEN_ROW, usedAt: NOW }],
      ['expired', { ...VALID_TOKEN_ROW, expiresAt: new Date(NOW.getTime() - 1) }],
      ['inactive user', { ...VALID_TOKEN_ROW, user: { ...VALID_TOKEN_ROW.user, isActive: false } }],
    ] as const;

    vi.useFakeTimers();
    vi.setSystemTime(NOW);

    for (const [label, tokenRow] of invalidRows) {
      vi.restoreAllMocks();
      const { findUnique } = mockPrismaCompleteReset(tokenRow as typeof VALID_TOKEN_ROW | null);
      const tenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');
      const hashSpy = vi.spyOn(passwordService, 'hashPassword');

      const error: unknown = await passwordResetService
        .completeReset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CONTEXT)
        .then(
          () => null,
          (reason: unknown) => reason,
        );

      expect(error, label).toBeInstanceOf(BadRequestError);
      expect((error as Error).message, label).toBe('Invalid or expired reset link');
      expect(findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash } }));
      expect(tenantSpy, label).not.toHaveBeenCalled();
      expect(hashSpy, label).not.toHaveBeenCalled();
    }
  });

  it('rejects an unacceptable password with 422 on newPassword without consuming the token', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockPrismaCompleteReset(VALID_TOKEN_ROW);
    const tenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');
    const hashSpy = vi.spyOn(passwordService, 'hashPassword');

    const error: unknown = await passwordResetService
      .completeReset({ token: RAW_TOKEN, newPassword: 'password123' }, CONTEXT)
      .then(
        () => null,
        (reason: unknown) => reason,
      );

    expect(error).toBeInstanceOf(ValidationError);
    const validationError = error as ValidationError;
    expect(validationError.details?.[0]?.path).toBe('newPassword');
    expect(validationError.details?.[0]?.message).toContain('too common');
    expect(tenantSpy).not.toHaveBeenCalled();
    expect(hashSpy).not.toHaveBeenCalled();
  });

  it('rethrows non-policy errors from the password policy validator', async () => {
    mockPrismaCompleteReset(VALID_TOKEN_ROW);
    const passwordValidator = await import('../../../../src/validators/password.js');
    vi.spyOn(passwordValidator, 'assertPasswordAcceptable').mockImplementation(() => {
      throw new Error('unexpected validator failure');
    });
    const tenantSpy = vi.spyOn(tenantDatabase, 'tenantDb');

    await expect(
      passwordResetService.completeReset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CONTEXT),
    ).rejects.toThrow('unexpected validator failure');
    expect(tenantSpy).not.toHaveBeenCalled();
  });

  it('completes the reset atomically: claims token, updates password, deletes other tokens, revokes sessions, audits, and emails', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockPrismaCompleteReset(VALID_TOKEN_ROW);
    const hashSpy = vi
      .spyOn(passwordService, 'hashPassword')
      .mockResolvedValue('new-password-hash');
    const auditSpy = vi.spyOn(auditService, 'recordAudit').mockResolvedValue(undefined);
    const email = mockEmailService();
    const tx = {
      passwordResetToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        update: vi.fn().mockResolvedValue({}),
      },
      refreshToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 2 }),
      },
    };
    const transaction = mockTenantTransaction(tx);

    await passwordResetService.completeReset(
      { token: RAW_TOKEN, newPassword: NEW_PASSWORD },
      CONTEXT,
    );

    expect(hashSpy).toHaveBeenCalledWith(NEW_PASSWORD);
    expect(tenantDatabase.tenantDb).toHaveBeenCalledWith(FARM_ID);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.passwordResetToken.updateMany).toHaveBeenCalledWith({
      where: { id: TOKEN_ID, usedAt: null, expiresAt: { gt: NOW } },
      data: { usedAt: NOW },
    });
    expect(tx.user.update).toHaveBeenCalledWith({
      where: { id: USER_ID },
      data: {
        passwordHash: 'new-password-hash',
        passwordChangedAt: NOW,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
    expect(tx.passwordResetToken.deleteMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, id: { not: TOKEN_ID } },
    });
    expect(tx.refreshToken.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, revokedAt: null },
      data: { revokedAt: NOW },
    });
    expect(auditSpy).toHaveBeenCalledWith(
      {
        action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
        farmId: FARM_ID,
        userId: USER_ID,
        entityType: 'User',
        entityId: USER_ID,
        metadata: { tokenId: TOKEN_ID },
        context: CONTEXT,
      },
      tx,
    );
    expect(email.sendPasswordChangedEmail).toHaveBeenCalledWith({
      to: VALID_TOKEN_ROW.user.email,
      firstName: VALID_TOKEN_ROW.user.firstName,
    });

    const serializedCalls = JSON.stringify({
      policy: tx.user.update.mock.calls,
      audit: auditSpy.mock.calls,
      email: email.sendPasswordChangedEmail.mock.calls,
    });
    expect(serializedCalls).not.toContain(RAW_TOKEN);
    expect(serializedCalls).not.toContain(NEW_PASSWORD);
  });

  it('fails generically when the token claim loses a race', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    mockPrismaCompleteReset(VALID_TOKEN_ROW);
    vi.spyOn(passwordService, 'hashPassword').mockResolvedValue('new-password-hash');
    const auditSpy = vi.spyOn(auditService, 'recordAudit').mockResolvedValue(undefined);
    const email = mockEmailService();
    const tx = {
      passwordResetToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
      user: {
        update: vi.fn().mockResolvedValue({}),
      },
      refreshToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    };
    mockTenantTransaction(tx);

    const error: unknown = await passwordResetService
      .completeReset({ token: RAW_TOKEN, newPassword: NEW_PASSWORD }, CONTEXT)
      .then(
        () => null,
        (reason: unknown) => reason,
      );

    expect(error).toBeInstanceOf(BadRequestError);
    expect((error as Error).message).toBe('Invalid or expired reset link');
    expect(tx.user.update).not.toHaveBeenCalled();
    expect(tx.passwordResetToken.deleteMany).not.toHaveBeenCalled();
    expect(tx.refreshToken.updateMany).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();
    expect(email.sendPasswordChangedEmail).not.toHaveBeenCalled();
  });

  it('logs a warning without the email address when the password-changed notice fails', async () => {
    mockPrismaCompleteReset(VALID_TOKEN_ROW);
    vi.spyOn(passwordService, 'hashPassword').mockResolvedValue('new-password-hash');
    vi.spyOn(auditService, 'recordAudit').mockResolvedValue(undefined);
    const tx = {
      passwordResetToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      user: {
        update: vi.fn().mockResolvedValue({}),
      },
      refreshToken: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    };
    mockTenantTransaction(tx);

    const rejectingEmail = vi
      .fn<(input: PasswordChangedEmailArgs) => Promise<{ id?: string }>>()
      .mockRejectedValue(new Error('SMTP outage'));
    vi.spyOn(emailService, 'getEmailService').mockReturnValue({
      sendPasswordResetEmail: vi.fn(),
      sendPasswordChangedEmail: rejectingEmail,
    } as unknown as ReturnType<typeof emailService.getEmailService>);

    await passwordResetService.completeReset(
      { token: RAW_TOKEN, newPassword: NEW_PASSWORD },
      CONTEXT,
    );
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    const warnArgs = loggerWarnMock.mock.calls[0] as unknown[];
    expect(warnArgs[1]).toBe('Failed to send password changed email');
    expect(JSON.stringify(warnArgs)).not.toContain(VALID_TOKEN_ROW.user.email);

    loggerWarnMock.mockReset();
    vi.spyOn(emailService, 'getEmailService').mockImplementation(() => {
      throw new Error('Email provider misconfigured');
    });

    await passwordResetService.completeReset(
      { token: RAW_TOKEN, newPassword: NEW_PASSWORD },
      CONTEXT,
    );

    expect(loggerWarnMock).toHaveBeenCalledTimes(1);
    const syncWarnArgs = loggerWarnMock.mock.calls[0] as unknown[];
    expect(syncWarnArgs[1]).toBe('Failed to send password changed email');
    expect(JSON.stringify(syncWarnArgs)).not.toContain(VALID_TOKEN_ROW.user.email);
  });
});
