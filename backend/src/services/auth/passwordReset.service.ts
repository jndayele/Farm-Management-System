import { getPrisma } from '../../config/database.js';
import { getEnv } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { tenantDb } from '../../config/tenantDatabase.js';
import { AUDIT_ACTIONS } from '../../constants/auditActions.js';
import { generateToken, sha256Hex } from '../../utils/crypto.js';
import { BadRequestError, ValidationError } from '../../utils/errors.js';
import type { RequestContext } from '../../utils/requestContext.js';
import type { ForgotPasswordInput, ResetPasswordInput } from '../../validators/auth.validators.js';
import { assertPasswordAcceptable } from '../../validators/password.js';
import { recordAudit, recordAuditSafe } from '../audit.service.js';
import { getEmailService } from '../email/email.service.js';
import { hashPassword } from './password.service.js';

const resetLogger = createLogger('password-reset-service');

export const RESET_COOLDOWN_MS = 60 * 1000;
const MILLISECONDS_PER_MINUTE = 60 * 1000;
const INVALID_RESET_LINK_MESSAGE = 'Invalid or expired reset link';

export function isWithinResetCooldown(createdAt: Date, now: Date): boolean {
  return now.getTime() - createdAt.getTime() < RESET_COOLDOWN_MS;
}

export function getResetExpiry(now: Date, ttlMinutes: number): Date {
  return new Date(now.getTime() + ttlMinutes * MILLISECONDS_PER_MINUTE);
}

function sendResetEmailSafely(params: {
  userId: string;
  farmId: string;
  to: string;
  firstName: string;
  rawToken: string;
}): void {
  try {
    void getEmailService()
      .sendPasswordResetEmail({
        to: params.to,
        firstName: params.firstName,
        token: params.rawToken,
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Unknown error';
        resetLogger.warn(
          { userId: params.userId, farmId: params.farmId, error: message },
          'Failed to send password reset email',
        );
      });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    resetLogger.warn(
      { userId: params.userId, farmId: params.farmId, error: message },
      'Failed to send password reset email',
    );
  }
}

function sendPasswordChangedEmailSafely(params: {
  userId: string;
  farmId: string;
  to: string;
  firstName: string;
}): void {
  try {
    void getEmailService()
      .sendPasswordChangedEmail({
        to: params.to,
        firstName: params.firstName,
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Unknown error';
        resetLogger.warn(
          { userId: params.userId, farmId: params.farmId, error: message },
          'Failed to send password changed email',
        );
      });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    resetLogger.warn(
      { userId: params.userId, farmId: params.farmId, error: message },
      'Failed to send password changed email',
    );
  }
}

export async function requestReset(
  input: ForgotPasswordInput,
  context: RequestContext,
): Promise<void> {
  const email = input.email.trim().toLowerCase();
  const prisma = getPrisma();
  const now = new Date();

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true, farmId: true, email: true, firstName: true, isActive: true },
  });

  if (user === null || !user.isActive) {
    return;
  }

  const latestToken = await prisma.passwordResetToken.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });

  if (latestToken !== null && isWithinResetCooldown(latestToken.createdAt, now)) {
    return;
  }

  const rawToken = generateToken(32);
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = getResetExpiry(now, getEnv().PASSWORD_RESET_TTL_MINUTES);

  await tenantDb(user.farmId).$transaction(async (tx) => {
    await tx.passwordResetToken.deleteMany({
      where: {
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
    });

    await tx.passwordResetToken.create({
      data: {
        farmId: user.farmId,
        userId: user.id,
        tokenHash,
        expiresAt,
      },
    });
  });

  await recordAuditSafe({
    action: AUDIT_ACTIONS.PASSWORD_RESET_REQUESTED,
    farmId: user.farmId,
    userId: user.id,
    entityType: 'User',
    entityId: user.id,
    metadata: { expiresAt: expiresAt.toISOString() },
    context,
  });

  sendResetEmailSafely({
    userId: user.id,
    farmId: user.farmId,
    to: user.email,
    firstName: user.firstName,
    rawToken,
  });
}

export async function completeReset(
  input: ResetPasswordInput,
  context: RequestContext,
): Promise<void> {
  const tokenHash = sha256Hex(input.token);
  const now = new Date();

  const tokenRow = await getPrisma().passwordResetToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      farmId: true,
      userId: true,
      expiresAt: true,
      usedAt: true,
      user: {
        select: {
          id: true,
          farmId: true,
          email: true,
          firstName: true,
          lastName: true,
          isActive: true,
        },
      },
    },
  });

  if (
    tokenRow === null ||
    tokenRow.usedAt !== null ||
    tokenRow.expiresAt.getTime() <= now.getTime() ||
    !tokenRow.user.isActive
  ) {
    throw new BadRequestError(INVALID_RESET_LINK_MESSAGE);
  }

  try {
    assertPasswordAcceptable(input.newPassword, {
      email: tokenRow.user.email,
      firstName: tokenRow.user.firstName,
      lastName: tokenRow.user.lastName,
    });
  } catch (error) {
    if (error instanceof ValidationError) {
      throw new ValidationError(
        error.message,
        error.details?.map((detail) => ({
          ...detail,
          path: detail.path === 'password' ? 'newPassword' : detail.path,
        })),
      );
    }
    throw error;
  }

  // Hash before opening the transaction so DB locks are not held during Argon2.
  const passwordHash = await hashPassword(input.newPassword);

  await tenantDb(tokenRow.farmId).$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRow.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (claimed.count === 0) {
      throw new BadRequestError(INVALID_RESET_LINK_MESSAGE);
    }

    await tx.user.update({
      where: { id: tokenRow.user.id },
      data: {
        passwordHash,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    await tx.passwordResetToken.deleteMany({
      where: {
        userId: tokenRow.user.id,
        id: { not: tokenRow.id },
      },
    });

    await tx.refreshToken.updateMany({
      where: {
        userId: tokenRow.user.id,
        revokedAt: null,
      },
      data: { revokedAt: now },
    });

    await recordAudit(
      {
        action: AUDIT_ACTIONS.PASSWORD_RESET_COMPLETED,
        farmId: tokenRow.farmId,
        userId: tokenRow.user.id,
        entityType: 'User',
        entityId: tokenRow.user.id,
        metadata: { tokenId: tokenRow.id },
        context,
      },
      tx,
    );
  });

  sendPasswordChangedEmailSafely({
    userId: tokenRow.user.id,
    farmId: tokenRow.farmId,
    to: tokenRow.user.email,
    firstName: tokenRow.user.firstName,
  });
}
