import { Prisma, UserRole } from '@prisma/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as database from '../../../../src/config/database.js';
import * as tenantDatabase from '../../../../src/config/tenantDatabase.js';
import {
  computeLockUntil,
  emailHashPrefix,
  getMe,
  isAccountLocked,
  logout,
  register,
} from '../../../../src/services/auth/auth.service.js';
import * as refreshTokenService from '../../../../src/services/auth/refreshToken.service.js';
import * as auditService from '../../../../src/services/audit.service.js';
import { sha256Hex } from '../../../../src/utils/crypto.js';
import { ConflictError, UnauthorizedError } from '../../../../src/utils/errors.js';

describe('auth.service (unit)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emailHashPrefix returns the first 12 hex characters of sha256Hex', () => {
    const email = 'farmer@example.com';
    const prefix = emailHashPrefix(email);
    expect(prefix).toHaveLength(12);
    expect(prefix).toBe(sha256Hex(email).slice(0, 12));
    expect(prefix).not.toContain(email);
  });

  it('isAccountLocked checks whether lockedUntil is strictly in the future', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');
    expect(isAccountLocked(null, now)).toBe(false);
    expect(isAccountLocked(new Date(now.getTime() - 1), now)).toBe(false);
    expect(isAccountLocked(now, now)).toBe(false);
    expect(isAccountLocked(new Date(now.getTime() + 1), now)).toBe(true);
  });

  it('computeLockUntil locks only when attempts reach or exceed max', () => {
    const now = new Date('2026-12-24T12:00:00.000Z');
    expect(computeLockUntil(1, 5, 15, now)).toBeNull();
    expect(computeLockUntil(4, 5, 15, now)).toBeNull();

    const lockedAtFive = computeLockUntil(5, 5, 15, now);
    expect(lockedAtFive?.toISOString()).toBe('2026-12-24T12:15:00.000Z');

    const lockedAtSix = computeLockUntil(6, 5, 15, now);
    expect(lockedAtSix?.toISOString()).toBe('2026-12-24T12:15:00.000Z');
  });

  it('register translates Prisma P2002 race condition into ConflictError', async () => {
    const mockPrisma = {
      user: {
        findFirst: vi.fn().mockResolvedValue(null),
      },
    } as unknown as ReturnType<typeof database.getPrisma>;
    vi.spyOn(database, 'getPrisma').mockReturnValue(mockPrisma);

    const p2002Error = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '7.10.1',
    });

    vi.spyOn(tenantDatabase, 'tenantDb').mockReturnValue({
      $transaction: vi.fn().mockRejectedValue(p2002Error),
    } as unknown as ReturnType<typeof tenantDatabase.tenantDb>);

    await expect(
      register(
        {
          farmName: 'Race Farm',
          firstName: 'Ama',
          lastName: 'Mensah',
          email: 'race@example.com',
          password: 'SavannaHarvest2026!',
        },
        { ipAddress: '127.0.0.1' },
      ),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('getMe throws UnauthorizedError when user is missing or inactive', async () => {
    const farmId = '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a00';
    vi.spyOn(tenantDatabase, 'tenantDb').mockReturnValue({
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    } as unknown as ReturnType<typeof tenantDatabase.tenantDb>);

    await expect(
      getMe({
        id: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a10',
        farmId,
        role: UserRole.OWNER,
        email: 'ama@example.com',
        firstName: 'Ama',
        lastName: 'Mensah',
        sessionId: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a20',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('logout is a no-op when no refresh token is provided or token is unknown', async () => {
    const auditSpy = vi.spyOn(auditService, 'recordAuditSafe').mockResolvedValue(undefined);
    const revokeSpy = vi.spyOn(refreshTokenService, 'revokeRefreshToken').mockResolvedValue(null);

    await logout(undefined, { ipAddress: '127.0.0.1' });
    expect(revokeSpy).not.toHaveBeenCalled();
    expect(auditSpy).not.toHaveBeenCalled();

    const mockPrisma = {
      refreshToken: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
    } as unknown as ReturnType<typeof database.getPrisma>;
    vi.spyOn(database, 'getPrisma').mockReturnValue(mockPrisma);

    await logout('unknown-refresh-token', { ipAddress: '127.0.0.1' });
    expect(revokeSpy).toHaveBeenCalledWith('unknown-refresh-token');
    expect(auditSpy).not.toHaveBeenCalled();
  });
});
