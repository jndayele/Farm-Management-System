import { UserRole } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { getEnv } from '../../../../src/config/env.js';
import { AUDIT_ACTIONS } from '../../../../src/constants/auditActions.js';
import { REFRESH_REUSE_GRACE_SECONDS } from '../../../../src/constants/security.js';
import {
  deleteExpiredRefreshTokens,
  issueRefreshToken,
  revokeAllUserSessions,
  revokeRefreshToken,
  rotateRefreshToken,
} from '../../../../src/services/auth/refreshToken.service.js';
import { sha256Hex } from '../../../../src/utils/crypto.js';
import { UnauthorizedError } from '../../../../src/utils/errors.js';
import type { RequestContext } from '../../../../src/utils/requestContext.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../../helpers/db.js';
import { createFarm, createUser } from '../../../helpers/factories.js';

const GENERIC_MESSAGE = 'Invalid or expired session';
const CONTEXT: RequestContext = {
  ipAddress: '203.0.113.10',
  userAgent: 'vitest-agent',
  requestId: 'req-test-1',
};
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

async function expectUnauthorized(promise: Promise<unknown>): Promise<void> {
  const error: unknown = await promise.then(
    () => null,
    (reason: unknown) => reason,
  );

  expect(error).toBeInstanceOf(UnauthorizedError);
  expect((error as Error).message).toBe(GENERIC_MESSAGE);
}

describe('refreshToken.service (integration)', () => {
  const prisma = getTestPrisma();
  let farmId: string;
  let userId: string;
  let userEmail: string;
  let firstName: string;
  let lastName: string;

  beforeEach(async () => {
    await resetDatabase();
    const farm = await createFarm();
    const user = await createUser(farm.id, { role: UserRole.OWNER });
    farmId = farm.id;
    userId = user.id;
    userEmail = user.email;
    firstName = user.firstName;
    lastName = user.lastName;
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('issueRefreshToken stores only the hash, the family and the request context', async () => {
    const before = Date.now();
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const after = Date.now();

    expect(issued.token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(Buffer.from(issued.token, 'base64url')).toHaveLength(48);
    expect(issued.familyId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id: issued.id } });
    expect(row.tokenHash).toBe(sha256Hex(issued.token));
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.tokenHash).not.toBe(issued.token);
    expect(row.familyId).toBe(issued.familyId);
    expect(row.farmId).toBe(farmId);
    expect(row.userId).toBe(userId);
    expect(row.userAgent).toBe(CONTEXT.userAgent);
    expect(row.ipAddress).toBe(CONTEXT.ipAddress);
    expect(row.revokedAt).toBeNull();
    expect(row.replacedById).toBeNull();
    const ttlDays = getEnv().REFRESH_TOKEN_TTL_DAYS;
    expect(row.expiresAt.getTime()).toBeGreaterThanOrEqual(before + ttlDays * MILLISECONDS_PER_DAY);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(after + ttlDays * MILLISECONDS_PER_DAY);
    expect(row.expiresAt.getTime()).toBe(issued.expiresAt.getTime());
    expect(JSON.stringify(row)).not.toContain(issued.token);
  });

  it('issueRefreshToken reuses a provided familyId', async () => {
    const first = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const second = await issueRefreshToken({
      userId,
      farmId,
      familyId: first.familyId,
      context: {},
    });

    expect(second.familyId).toBe(first.familyId);

    const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id: second.id } });
    expect(row.userAgent).toBeNull();
    expect(row.ipAddress).toBeNull();
  });

  it('rotateRefreshToken returns a new token in the same family and marks the old row replaced', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const rotated = await rotateRefreshToken(issued.token, {
      ipAddress: '198.51.100.20',
      userAgent: 'second-agent',
    });

    expect(rotated.token).not.toBe(issued.token);
    expect(rotated.familyId).toBe(issued.familyId);
    expect(rotated.user).toEqual({
      id: userId,
      farmId,
      role: UserRole.OWNER,
      isActive: true,
      email: userEmail,
      firstName,
      lastName,
    });

    const oldRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: issued.id } });
    expect(oldRow.revokedAt).not.toBeNull();
    expect(oldRow.replacedById).not.toBeNull();

    const newRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { id: oldRow.replacedById ?? '' },
    });
    expect(newRow.tokenHash).toBe(sha256Hex(rotated.token));
    expect(newRow.familyId).toBe(issued.familyId);
    expect(newRow.userId).toBe(userId);
    expect(newRow.farmId).toBe(farmId);
    expect(newRow.expiresAt.getTime()).toBe(rotated.expiresAt.getTime());
    expect(newRow.revokedAt).toBeNull();
    expect(newRow.replacedById).toBeNull();
    expect(newRow.userAgent).toBe('second-agent');
    expect(newRow.ipAddress).toBe('198.51.100.20');
    expect(JSON.stringify(newRow)).not.toContain(rotated.token);
  });

  it('rejects expired tokens', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    await prisma.refreshToken.update({
      where: { id: issued.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expectUnauthorized(rotateRefreshToken(issued.token, CONTEXT));

    const row = await prisma.refreshToken.findUniqueOrThrow({ where: { id: issued.id } });
    expect(row.revokedAt).toBeNull();
  });

  it('rejects unknown tokens', async () => {
    await expectUnauthorized(rotateRefreshToken('unknown-raw-token', CONTEXT));
    await expectUnauthorized(rotateRefreshToken('', CONTEXT));
  });

  it('rejects an inactive user and revokes the whole family', async () => {
    const first = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const second = await issueRefreshToken({
      userId,
      farmId,
      familyId: first.familyId,
      context: CONTEXT,
    });
    await prisma.user.update({ where: { id: userId }, data: { isActive: false } });

    await expectUnauthorized(rotateRefreshToken(first.token, CONTEXT));

    const rows = await prisma.refreshToken.findMany({
      where: { familyId: first.familyId },
      select: { id: true, revokedAt: true, replacedById: true },
    });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.revokedAt).not.toBeNull();
      expect(row.replacedById).toBeNull();
    }

    const secondRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: second.id } });
    expect(secondRow.revokedAt).not.toBeNull();
  });

  it('replay inside the grace window fails without revoking the family', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const rotated = await rotateRefreshToken(issued.token, CONTEXT);

    await expectUnauthorized(rotateRefreshToken(issued.token, CONTEXT));

    const activeInFamily = await prisma.refreshToken.count({
      where: { familyId: issued.familyId, revokedAt: null },
    });
    expect(activeInFamily).toBe(1);

    const oldRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: issued.id } });
    expect(oldRow.replacedById).not.toBeNull();

    const next = await rotateRefreshToken(rotated.token, CONTEXT);
    expect(next.familyId).toBe(issued.familyId);
    expect(next.token).not.toBe(rotated.token);
  });

  it('replay after the grace window revokes the whole family and records TOKEN_REUSE_DETECTED', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const rotated = await rotateRefreshToken(issued.token, CONTEXT);

    await prisma.refreshToken.update({
      where: { id: issued.id },
      data: {
        revokedAt: new Date(Date.now() - (REFRESH_REUSE_GRACE_SECONDS + 5) * 1000),
      },
    });

    await expectUnauthorized(rotateRefreshToken(issued.token, CONTEXT));

    const familyRows = await prisma.refreshToken.findMany({
      where: { familyId: issued.familyId },
    });
    expect(familyRows.length).toBeGreaterThanOrEqual(2);
    for (const row of familyRows) {
      expect(row.revokedAt).not.toBeNull();
    }

    const audit = await prisma.auditLog.findFirst({
      where: { action: AUDIT_ACTIONS.TOKEN_REUSE_DETECTED },
    });
    expect(audit).not.toBeNull();
    expect(audit?.farmId).toBe(farmId);
    expect(audit?.userId).toBe(userId);
    expect(audit?.ipAddress).toBe(CONTEXT.ipAddress);
    expect(audit?.userAgent).toBe(CONTEXT.userAgent);
    expect(audit?.requestId).toBe(CONTEXT.requestId);
    expect(audit?.metadata).toMatchObject({
      userId,
      farmId,
      familyId: issued.familyId,
    });
    expect(JSON.stringify(audit)).not.toContain(issued.token);
    expect(JSON.stringify(audit)).not.toContain(rotated.token);

    await expectUnauthorized(rotateRefreshToken(rotated.token, CONTEXT));
  });

  it('two concurrent rotations of the same token produce exactly one success', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });

    const results = await Promise.allSettled([
      rotateRefreshToken(issued.token, CONTEXT),
      rotateRefreshToken(issued.token, CONTEXT),
    ]);

    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const rejectedReason = (rejected[0] as PromiseRejectedResult).reason as unknown;
    expect(rejectedReason).toBeInstanceOf(UnauthorizedError);
    expect((rejectedReason as Error).message).toBe(GENERIC_MESSAGE);

    const winner = (
      fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof rotateRefreshToken>>>
    ).value;
    expect(winner.familyId).toBe(issued.familyId);

    const activeInFamily = await prisma.refreshToken.count({
      where: { familyId: issued.familyId, revokedAt: null },
    });
    expect(activeInFamily).toBe(1);

    const next = await rotateRefreshToken(winner.token, CONTEXT);
    expect(next.familyId).toBe(issued.familyId);
  });

  it('revokeRefreshToken revokes the whole family, is idempotent and returns null for unknown tokens', async () => {
    const issued = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const rotated = await rotateRefreshToken(issued.token, CONTEXT);

    const familyId = await revokeRefreshToken(issued.token);
    expect(familyId).toBe(issued.familyId);

    const rows = await prisma.refreshToken.findMany({ where: { familyId: issued.familyId } });
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const row of rows) {
      expect(row.revokedAt).not.toBeNull();
    }

    await expect(revokeRefreshToken(issued.token)).resolves.toBe(issued.familyId);
    await expect(revokeRefreshToken('missing-token')).resolves.toBeNull();
    await expectUnauthorized(rotateRefreshToken(rotated.token, CONTEXT));
  });

  it('revokeAllUserSessions revokes all families except exceptFamilyId', async () => {
    const kept = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const revoked = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const rotatedRevoked = await rotateRefreshToken(revoked.token, CONTEXT);

    const otherFarm = await createFarm();
    const otherUser = await createUser(otherFarm.id);
    const otherIssued = await issueRefreshToken({
      userId: otherUser.id,
      farmId: otherFarm.id,
      context: CONTEXT,
    });

    const count = await revokeAllUserSessions(userId, { exceptFamilyId: kept.familyId });
    expect(count).toBe(1);

    const keptRow = await prisma.refreshToken.findUniqueOrThrow({ where: { id: kept.id } });
    expect(keptRow.revokedAt).toBeNull();

    const revokedRows = await prisma.refreshToken.findMany({
      where: { familyId: revoked.familyId },
    });
    expect(revokedRows).toHaveLength(2);
    for (const row of revokedRows) {
      expect(row.revokedAt).not.toBeNull();
    }
    expect(sha256Hex(rotatedRevoked.token)).toBe(
      (
        await prisma.refreshToken.findFirstOrThrow({
          where: { familyId: revoked.familyId, replacedById: null },
        })
      ).tokenHash,
    );

    const otherRow = await prisma.refreshToken.findUniqueOrThrow({
      where: { id: otherIssued.id },
    });
    expect(otherRow.revokedAt).toBeNull();

    const allCount = await revokeAllUserSessions(userId);
    expect(allCount).toBeGreaterThanOrEqual(1);
    const keptAfter = await prisma.refreshToken.findUniqueOrThrow({ where: { id: kept.id } });
    expect(keptAfter.revokedAt).not.toBeNull();
    await expectUnauthorized(rotateRefreshToken(kept.token, CONTEXT));
  });

  it('deleteExpiredRefreshTokens removes only rows expired or revoked before the cutoff', async () => {
    const cutoff = new Date('2026-01-01T00:00:00.000Z');
    const oldDate = new Date('2025-12-01T00:00:00.000Z');
    const recentDate = new Date('2026-02-01T00:00:00.000Z');
    const futureDate = new Date('2027-01-01T00:00:00.000Z');

    const expiredOld = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const revokedOld = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const expiredRecent = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const revokedRecent = await issueRefreshToken({ userId, farmId, context: CONTEXT });
    const activeFuture = await issueRefreshToken({ userId, farmId, context: CONTEXT });

    await prisma.refreshToken.update({
      where: { id: expiredOld.id },
      data: { expiresAt: oldDate, revokedAt: null },
    });
    await prisma.refreshToken.update({
      where: { id: revokedOld.id },
      data: { expiresAt: futureDate, revokedAt: oldDate },
    });
    await prisma.refreshToken.update({
      where: { id: expiredRecent.id },
      data: { expiresAt: recentDate, revokedAt: null },
    });
    await prisma.refreshToken.update({
      where: { id: revokedRecent.id },
      data: { expiresAt: futureDate, revokedAt: recentDate },
    });
    await prisma.refreshToken.update({
      where: { id: activeFuture.id },
      data: { expiresAt: futureDate, revokedAt: null },
    });

    const deleted = await deleteExpiredRefreshTokens(cutoff);
    expect(deleted).toBe(2);

    const remaining = await prisma.refreshToken.findMany({
      where: {
        id: {
          in: [expiredOld.id, revokedOld.id, expiredRecent.id, revokedRecent.id, activeFuture.id],
        },
      },
      select: { id: true },
    });
    expect(remaining.map((row) => row.id).sort()).toEqual(
      [expiredRecent.id, revokedRecent.id, activeFuture.id].sort(),
    );
  });
});
