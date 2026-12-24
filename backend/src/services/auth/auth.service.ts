import { randomUUID } from 'node:crypto';
import { Prisma, UserRole } from '@prisma/client';
import { getPrisma } from '../../config/database.js';
import { getEnv } from '../../config/env.js';
import { createLogger } from '../../config/logger.js';
import { tenantDb } from '../../config/tenantDatabase.js';
import { AUDIT_ACTIONS } from '../../constants/auditActions.js';
import { type Permission, ROLE_PERMISSIONS } from '../../constants/permissions.js';
import type { AuthCookieTokens } from '../../utils/cookies.js';
import { sha256Hex } from '../../utils/crypto.js';
import { generateCsrfToken } from '../../utils/csrf.js';
import {
  ConflictError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../../utils/errors.js';
import type { AuthUser } from '../../utils/policies.js';
import type { RequestContext } from '../../utils/requestContext.js';
import {
  type PublicFarm,
  type PublicUser,
  toPublicFarm,
  toPublicUser,
} from '../../utils/serializers.js';
import type {
  ChangePasswordInput,
  LoginInput,
  RegisterInput,
} from '../../validators/auth.validators.js';
import { assertPasswordAcceptable } from '../../validators/password.js';
import { recordAudit, recordAuditSafe } from '../audit.service.js';
import { getEmailService } from '../email/email.service.js';
import { bootstrapFarmDefaults } from '../farmBootstrap.service.js';
import { signAccessToken } from './accessToken.service.js';
import {
  hashPassword,
  needsRehash,
  verifyAgainstDummy,
  verifyPassword,
} from './password.service.js';
import {
  issueRefreshToken,
  revokeAllUserSessions,
  revokeRefreshToken,
  rotateRefreshToken,
} from './refreshToken.service.js';

const authLogger = createLogger('auth-service');

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
const ACCOUNT_LOCKED_MESSAGE = 'Too many failed attempts. Try again later.';
const INVALID_SESSION_MESSAGE = 'Invalid or expired session';
const DUPLICATE_EMAIL_MESSAGE = 'An account with this email already exists';
const MILLISECONDS_PER_MINUTE = 60 * 1000;

export interface AuthSessionResult {
  user: PublicUser;
  farm: PublicFarm;
  tokens: AuthCookieTokens;
}

export interface MeResult {
  user: PublicUser;
  farm: PublicFarm;
  permissions: Permission[];
}

export function emailHashPrefix(email: string): string {
  return sha256Hex(email).slice(0, 12);
}

export function isAccountLocked(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

export function computeLockUntil(
  failedAttempts: number,
  maxFailedAttempts: number,
  lockMinutes: number,
  now: Date,
): Date | null {
  if (failedAttempts >= maxFailedAttempts) {
    return new Date(now.getTime() + lockMinutes * MILLISECONDS_PER_MINUTE);
  }
  return null;
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

async function issueSessionTokens(
  user: { id: string; farmId: string; role: UserRole },
  context: RequestContext,
): Promise<{ tokens: AuthCookieTokens; familyId: string }> {
  const refresh = await issueRefreshToken({
    userId: user.id,
    farmId: user.farmId,
    context,
  });

  const accessToken = await signAccessToken({
    userId: user.id,
    farmId: user.farmId,
    role: user.role,
    sessionId: refresh.familyId,
  });

  const csrfToken = generateCsrfToken();

  return {
    tokens: {
      accessToken,
      refreshToken: refresh.token,
      csrfToken,
    },
    familyId: refresh.familyId,
  };
}

export async function register(
  input: RegisterInput,
  context: RequestContext,
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();

  assertPasswordAcceptable(input.password, {
    email,
    firstName: input.firstName,
    lastName: input.lastName,
  });

  const existing = await getPrisma().user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    select: { id: true },
  });

  if (existing !== null) {
    throw new ConflictError(DUPLICATE_EMAIL_MESSAGE);
  }

  // Hash before opening the transaction so DB locks are not held during Argon2.
  const passwordHash = await hashPassword(input.password);
  const farmId = randomUUID();

  let created: {
    farm: PublicFarm;
    user: PublicUser;
    authUser: { id: string; farmId: string; role: UserRole };
  };

  try {
    created = await tenantDb(farmId).$transaction(async (tx) => {
      const farm = await tx.farm.create({
        data: {
          id: farmId,
          name: input.farmName,
          phone: input.phone ?? null,
          region: input.region ?? null,
          district: input.district ?? null,
        },
      });

      const user = await tx.user.create({
        data: {
          farmId,
          email,
          passwordHash,
          firstName: input.firstName,
          lastName: input.lastName,
          phone: input.phone ?? null,
          role: UserRole.OWNER,
          isActive: true,
        },
      });

      await bootstrapFarmDefaults(tx, farmId);

      const publicFarm = toPublicFarm(farm);
      const publicUser = toPublicUser(user);

      await recordAudit(
        {
          action: AUDIT_ACTIONS.FARM_REGISTERED,
          farmId,
          userId: user.id,
          entityType: 'Farm',
          entityId: farmId,
          after: {
            farmName: publicFarm.name,
            region: publicFarm.region,
            district: publicFarm.district,
            ownerRole: publicUser.role,
          },
          context,
        },
        tx,
      );

      return {
        farm: publicFarm,
        user: publicUser,
        authUser: { id: user.id, farmId: user.farmId, role: user.role },
      };
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new ConflictError(DUPLICATE_EMAIL_MESSAGE);
    }
    throw error;
  }

  const { tokens } = await issueSessionTokens(created.authUser, context);

  return {
    user: created.user,
    farm: created.farm,
    tokens,
  };
}

export async function login(
  input: LoginInput,
  context: RequestContext,
): Promise<AuthSessionResult> {
  const email = input.email.trim().toLowerCase();
  const prisma = getPrisma();
  const now = new Date();

  const user = await prisma.user.findFirst({
    where: { email: { equals: email, mode: 'insensitive' } },
    include: { farm: true },
  });

  if (user === null) {
    await verifyAgainstDummy(input.password);
    await recordAuditSafe({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      farmId: null,
      userId: null,
      entityType: 'User',
      entityId: null,
      metadata: {
        emailHash: emailHashPrefix(email),
        reason: 'unknown_email',
      },
      context,
    });
    throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
  }

  if (!user.isActive) {
    await verifyAgainstDummy(input.password);
    await recordAuditSafe({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      farmId: user.farmId,
      userId: user.id,
      entityType: 'User',
      entityId: user.id,
      metadata: { reason: 'inactive' },
      context,
    });
    throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
  }

  if (isAccountLocked(user.lockedUntil, now)) {
    await recordAuditSafe({
      action: AUDIT_ACTIONS.LOGIN_LOCKED,
      farmId: user.farmId,
      userId: user.id,
      entityType: 'User',
      entityId: user.id,
      metadata: {
        reason: 'locked',
        lockedUntil: user.lockedUntil?.toISOString() ?? null,
      },
      context,
    });
    throw new TooManyRequestsError(ACCOUNT_LOCKED_MESSAGE);
  }

  const isPasswordValid = await verifyPassword(user.passwordHash, input.password);

  if (!isPasswordValid) {
    const env = getEnv();
    const lockResult = await prisma.$transaction(async (tx) => {
      const incremented = await tx.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: { increment: 1 } },
        select: { failedLoginAttempts: true },
      });

      const lockedUntil = computeLockUntil(
        incremented.failedLoginAttempts,
        env.LOGIN_MAX_FAILED_ATTEMPTS,
        env.LOGIN_LOCK_MINUTES,
        now,
      );

      if (lockedUntil !== null) {
        await tx.user.update({
          where: { id: user.id },
          data: { lockedUntil },
        });
      }

      return { failedAttempts: incremented.failedLoginAttempts, lockedUntil };
    });

    if (lockResult.lockedUntil !== null) {
      await recordAuditSafe({
        action: AUDIT_ACTIONS.LOGIN_LOCKED,
        farmId: user.farmId,
        userId: user.id,
        entityType: 'User',
        entityId: user.id,
        metadata: {
          failedAttempts: lockResult.failedAttempts,
          lockedUntil: lockResult.lockedUntil.toISOString(),
        },
        context,
      });
    }

    await recordAuditSafe({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      farmId: user.farmId,
      userId: user.id,
      entityType: 'User',
      entityId: user.id,
      metadata: {
        reason: 'invalid_password',
        failedAttempts: lockResult.failedAttempts,
      },
      context,
    });

    throw new UnauthorizedError(INVALID_CREDENTIALS_MESSAGE);
  }

  const shouldRehash = needsRehash(user.passwordHash);
  const newPasswordHash = shouldRehash ? await hashPassword(input.password) : undefined;

  const updatedUser = await prisma.user.update({
    where: { id: user.id },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
      ...(newPasswordHash !== undefined ? { passwordHash: newPasswordHash } : {}),
    },
  });

  const { tokens, familyId } = await issueSessionTokens(updatedUser, context);

  await recordAuditSafe({
    action: AUDIT_ACTIONS.LOGIN_SUCCESS,
    farmId: updatedUser.farmId,
    userId: updatedUser.id,
    entityType: 'User',
    entityId: updatedUser.id,
    metadata: {
      familyId,
      rehashed: shouldRehash,
    },
    context,
  });

  return {
    user: toPublicUser(updatedUser),
    farm: toPublicFarm(user.farm),
    tokens,
  };
}

export async function getMe(authUser: AuthUser): Promise<MeResult> {
  const user = await tenantDb(authUser.farmId).user.findUnique({
    where: { id: authUser.id },
    include: { farm: true },
  });

  if (user === null || !user.isActive) {
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }

  return {
    user: toPublicUser(user),
    farm: toPublicFarm(user.farm),
    permissions: [...ROLE_PERMISSIONS[user.role]],
  };
}

export async function logout(
  rawRefreshToken: string | undefined,
  context: RequestContext,
): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }

  const tokenRecord = await getPrisma().refreshToken.findUnique({
    where: { tokenHash: sha256Hex(rawRefreshToken) },
    select: { farmId: true, userId: true, familyId: true },
  });

  const revokedFamilyId = await revokeRefreshToken(rawRefreshToken);

  if (revokedFamilyId !== null) {
    await recordAuditSafe({
      action: AUDIT_ACTIONS.LOGOUT,
      farmId: tokenRecord?.farmId ?? null,
      userId: tokenRecord?.userId ?? null,
      entityType: 'RefreshToken',
      entityId: null,
      metadata: { familyId: revokedFamilyId },
      context,
    });
  }
}

export async function refreshSession(
  rawRefreshToken: string | undefined,
  context: RequestContext,
): Promise<AuthSessionResult> {
  if (!rawRefreshToken) {
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }

  const rotated = await rotateRefreshToken(rawRefreshToken, context);

  const user = await tenantDb(rotated.user.farmId).user.findUnique({
    where: { id: rotated.user.id },
    include: { farm: true },
  });

  if (user === null || !user.isActive) {
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }

  const accessToken = await signAccessToken({
    userId: user.id,
    farmId: user.farmId,
    role: user.role,
    sessionId: rotated.familyId,
  });

  const csrfToken = generateCsrfToken();

  await recordAuditSafe({
    action: AUDIT_ACTIONS.TOKEN_REFRESHED,
    farmId: user.farmId,
    userId: user.id,
    entityType: 'RefreshToken',
    entityId: null,
    metadata: { familyId: rotated.familyId },
    context,
  });

  return {
    user: toPublicUser(user),
    farm: toPublicFarm(user.farm),
    tokens: {
      accessToken,
      refreshToken: rotated.token,
      csrfToken,
    },
  };
}

export async function logoutAll(authUser: AuthUser, context: RequestContext): Promise<void> {
  const revokedCount = await revokeAllUserSessions(authUser.id);

  await recordAuditSafe({
    action: AUDIT_ACTIONS.LOGOUT_ALL,
    farmId: authUser.farmId,
    userId: authUser.id,
    entityType: 'User',
    entityId: authUser.id,
    metadata: { revokedCount },
    context,
  });
}

export async function changePassword(
  authUser: AuthUser,
  input: ChangePasswordInput,
  context: RequestContext,
): Promise<void> {
  const user = await tenantDb(authUser.farmId).user.findUnique({
    where: { id: authUser.id },
  });

  if (user === null || !user.isActive) {
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }

  const isCurrentValid = await verifyPassword(user.passwordHash, input.currentPassword);
  if (!isCurrentValid) {
    await recordAuditSafe({
      action: AUDIT_ACTIONS.PASSWORD_CHANGE_FAILED,
      farmId: user.farmId,
      userId: user.id,
      entityType: 'User',
      entityId: user.id,
      metadata: { reason: 'incorrect_current_password' },
      context,
    });
    throw new ValidationError('Current password is incorrect', [
      { path: 'currentPassword', message: 'Current password is incorrect' },
    ]);
  }

  if (input.newPassword === input.currentPassword) {
    throw new ValidationError('Password is not acceptable', [
      { path: 'newPassword', message: 'New password must differ from the current password' },
    ]);
  }

  try {
    assertPasswordAcceptable(input.newPassword, {
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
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

  const newPasswordHash = await hashPassword(input.newPassword);
  const now = new Date();

  await tenantDb(authUser.farmId).$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newPasswordHash,
        passwordChangedAt: now,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    await recordAudit(
      {
        action: AUDIT_ACTIONS.PASSWORD_CHANGED,
        farmId: user.farmId,
        userId: user.id,
        entityType: 'User',
        entityId: user.id,
        metadata: { sessionId: authUser.sessionId },
        context,
      },
      tx,
    );
  });

  await revokeAllUserSessions(user.id, { exceptFamilyId: authUser.sessionId });

  try {
    void getEmailService()
      .sendPasswordChangedEmail({
        to: user.email,
        firstName: user.firstName,
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'Unknown error';
        authLogger.warn(
          { userId: user.id, farmId: user.farmId, error: message },
          'Failed to send password changed email',
        );
      });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    authLogger.warn(
      { userId: user.id, farmId: user.farmId, error: message },
      'Failed to send password changed email',
    );
  }
}
