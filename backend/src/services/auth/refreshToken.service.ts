import { randomUUID } from 'node:crypto';
import type { UserRole } from '@prisma/client';
import { getPrisma } from '../../config/database.js';
import { getEnv } from '../../config/env.js';
import { AUDIT_ACTIONS } from '../../constants/auditActions.js';
import { REFRESH_REUSE_GRACE_SECONDS } from '../../constants/security.js';
import { generateToken, sha256Hex } from '../../utils/crypto.js';
import { UnauthorizedError } from '../../utils/errors.js';
import type { RequestContext } from '../../utils/requestContext.js';
import { recordAuditSafe } from '../audit.service.js';

const GENERIC_ERROR_MESSAGE = 'Invalid or expired session';
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export interface IssueRefreshTokenInput {
  userId: string;
  farmId: string;
  familyId?: string;
  context: RequestContext;
}

export interface IssuedRefreshToken {
  token: string;
  familyId: string;
  expiresAt: Date;
  id: string;
}

export interface RefreshTokenUser {
  id: string;
  farmId: string;
  role: UserRole;
  isActive: boolean;
  email: string;
  firstName: string;
  lastName: string;
}

export interface RotatedRefreshToken {
  user: RefreshTokenUser;
  token: string;
  familyId: string;
  expiresAt: Date;
}

type RotationOutcome =
  | { status: 'rotated'; result: RotatedRefreshToken }
  | { status: 'inactive' }
  | { status: 'claim_failed' };

function refreshTokenExpiry(now: Date): Date {
  const env = getEnv();
  return new Date(now.getTime() + env.REFRESH_TOKEN_TTL_DAYS * MILLISECONDS_PER_DAY);
}

export async function issueRefreshToken(
  input: IssueRefreshTokenInput,
): Promise<IssuedRefreshToken> {
  const token = generateToken(48);
  const tokenHash = sha256Hex(token);
  const familyId = input.familyId ?? randomUUID();
  const expiresAt = refreshTokenExpiry(new Date(Date.now()));

  const created = await getPrisma().refreshToken.create({
    data: {
      userId: input.userId,
      farmId: input.farmId,
      tokenHash,
      familyId,
      expiresAt,
      userAgent: input.context.userAgent ?? null,
      ipAddress: input.context.ipAddress ?? null,
    },
    select: { id: true },
  });

  return {
    token,
    familyId,
    expiresAt,
    id: created.id,
  };
}

async function handleClaimFailure(
  tokenId: string,
  familyId: string,
  userId: string,
  farmId: string,
  context: RequestContext,
): Promise<never> {
  const prisma = getPrisma();
  const current = await prisma.refreshToken.findUnique({ where: { id: tokenId } });
  const now = Date.now();

  if (
    current !== null &&
    current.replacedById !== null &&
    current.revokedAt !== null &&
    now - current.revokedAt.getTime() < REFRESH_REUSE_GRACE_SECONDS * 1000
  ) {
    throw new UnauthorizedError(GENERIC_ERROR_MESSAGE);
  }

  await prisma.refreshToken.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date(now) },
  });

  await recordAuditSafe({
    action: AUDIT_ACTIONS.TOKEN_REUSE_DETECTED,
    farmId,
    userId,
    entityType: 'RefreshToken',
    entityId: tokenId,
    metadata: { userId, farmId, familyId },
    context,
  });

  throw new UnauthorizedError(GENERIC_ERROR_MESSAGE);
}

export async function rotateRefreshToken(
  rawToken: string,
  context: RequestContext,
): Promise<RotatedRefreshToken> {
  const prisma = getPrisma();
  const tokenHash = sha256Hex(rawToken);
  const now = new Date(Date.now());

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      farmId: true,
      userId: true,
      familyId: true,
      expiresAt: true,
    },
  });

  if (existing === null || existing.expiresAt.getTime() <= now.getTime()) {
    throw new UnauthorizedError(GENERIC_ERROR_MESSAGE);
  }

  const outcome: RotationOutcome = await prisma.$transaction(async (tx) => {
    const claimed = await tx.refreshToken.updateMany({
      where: { id: existing.id, revokedAt: null, replacedById: null },
      data: { revokedAt: now },
    });

    if (claimed.count === 0) {
      return { status: 'claim_failed' };
    }

    const user = await tx.user.findUnique({
      where: { farmId_id: { farmId: existing.farmId, id: existing.userId } },
      select: {
        id: true,
        farmId: true,
        role: true,
        isActive: true,
        email: true,
        firstName: true,
        lastName: true,
      },
    });

    if (user === null || !user.isActive) {
      await tx.refreshToken.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { status: 'inactive' };
    }

    const token = generateToken(48);
    const expiresAt = refreshTokenExpiry(now);

    const successor = await tx.refreshToken.create({
      data: {
        farmId: existing.farmId,
        userId: existing.userId,
        tokenHash: sha256Hex(token),
        familyId: existing.familyId,
        expiresAt,
        userAgent: context.userAgent ?? null,
        ipAddress: context.ipAddress ?? null,
      },
      select: { id: true },
    });

    await tx.refreshToken.update({
      where: { id: existing.id },
      data: { replacedById: successor.id },
    });

    return {
      status: 'rotated',
      result: {
        user,
        token,
        familyId: existing.familyId,
        expiresAt,
      },
    };
  });

  if (outcome.status === 'inactive') {
    throw new UnauthorizedError(GENERIC_ERROR_MESSAGE);
  }

  if (outcome.status === 'claim_failed') {
    return handleClaimFailure(
      existing.id,
      existing.familyId,
      existing.userId,
      existing.farmId,
      context,
    );
  }

  return outcome.result;
}

export async function revokeRefreshToken(rawToken: string): Promise<string | null> {
  const prisma = getPrisma();
  const tokenHash = sha256Hex(rawToken);

  const existing = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { familyId: true },
  });

  if (existing === null) {
    return null;
  }

  await prisma.refreshToken.updateMany({
    where: { familyId: existing.familyId, revokedAt: null },
    data: { revokedAt: new Date(Date.now()) },
  });

  return existing.familyId;
}

export async function revokeAllUserSessions(
  userId: string,
  options: { exceptFamilyId?: string } = {},
): Promise<number> {
  const where = {
    userId,
    revokedAt: null,
    ...(options.exceptFamilyId !== undefined ? { familyId: { not: options.exceptFamilyId } } : {}),
  };

  const result = await getPrisma().refreshToken.updateMany({
    where,
    data: { revokedAt: new Date(Date.now()) },
  });

  return result.count;
}

export async function deleteExpiredRefreshTokens(olderThan: Date): Promise<number> {
  const result = await getPrisma().refreshToken.deleteMany({
    where: {
      OR: [{ expiresAt: { lt: olderThan } }, { revokedAt: { lt: olderThan } }],
    },
  });

  return result.count;
}
