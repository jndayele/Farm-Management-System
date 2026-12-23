import { randomUUID } from 'node:crypto';
import { AreaUnit, FarmUnitType, Prisma, UserRole } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import { createFarm, createUser } from '../../helpers/factories.js';

describe('foundation schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('inserts farm, user, refresh token, reset token, invitation, and farm unit successfully', async () => {
    const farm = await createFarm({
      name: 'Accra Valley Farm',
      region: 'Greater Accra',
      district: 'Ga West',
    });
    const user = await createUser(farm.id, {
      email: 'owner@accravalley.test',
      role: UserRole.OWNER,
    });
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const refreshToken = await prisma.refreshToken.create({
      data: {
        farmId: farm.id,
        userId: user.id,
        tokenHash: `refresh-${randomUUID()}`,
        familyId: randomUUID(),
        expiresAt,
      },
    });

    const resetToken = await prisma.passwordResetToken.create({
      data: {
        farmId: farm.id,
        userId: user.id,
        tokenHash: `reset-${randomUUID()}`,
        expiresAt,
      },
    });

    const invitation = await prisma.invitation.create({
      data: {
        farmId: farm.id,
        email: 'worker@accravalley.test',
        role: UserRole.WORKER,
        tokenHash: `invite-${randomUUID()}`,
        invitedById: user.id,
        expiresAt,
      },
    });

    const plot = await prisma.farmUnit.create({
      data: {
        farmId: farm.id,
        type: FarmUnitType.PLOT,
        name: 'North Plot',
        code: 'PLT-01',
        area: new Prisma.Decimal('12.50'),
        areaUnit: AreaUnit.ACRE,
      },
    });

    const pen = await prisma.farmUnit.create({
      data: {
        farmId: farm.id,
        type: FarmUnitType.PEN,
        name: 'Broiler Pen A',
        capacity: 500,
      },
    });

    expect(farm.currency).toBe('GHS');
    expect(farm.timezone).toBe('Africa/Accra');
    expect(user.farmId).toBe(farm.id);
    expect(refreshToken.userId).toBe(user.id);
    expect(resetToken.userId).toBe(user.id);
    expect(invitation.invitedById).toBe(user.id);
    expect(plot.area?.toString()).toBe('12.5');
    expect(pen.capacity).toBe(500);
  });

  it('rejects duplicate user email', async () => {
    const farm = await createFarm();
    await createUser(farm.id, { email: 'duplicate@farm.test' });

    await expect(createUser(farm.id, { email: 'duplicate@farm.test' })).rejects.toThrow();
  });

  it('rejects duplicate tokenHash on refresh, password reset, and invitation tokens', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    const refreshHash = `dup-refresh-${randomUUID()}`;
    await prisma.refreshToken.create({
      data: {
        farmId: farm.id,
        userId: user.id,
        tokenHash: refreshHash,
        familyId: randomUUID(),
        expiresAt,
      },
    });
    await expect(
      prisma.refreshToken.create({
        data: {
          farmId: farm.id,
          userId: user.id,
          tokenHash: refreshHash,
          familyId: randomUUID(),
          expiresAt,
        },
      }),
    ).rejects.toThrow();

    const resetHash = `dup-reset-${randomUUID()}`;
    await prisma.passwordResetToken.create({
      data: {
        farmId: farm.id,
        userId: user.id,
        tokenHash: resetHash,
        expiresAt,
      },
    });
    await expect(
      prisma.passwordResetToken.create({
        data: {
          farmId: farm.id,
          userId: user.id,
          tokenHash: resetHash,
          expiresAt,
        },
      }),
    ).rejects.toThrow();

    const inviteHash = `dup-invite-${randomUUID()}`;
    await prisma.invitation.create({
      data: {
        farmId: farm.id,
        email: 'first@farm.test',
        role: UserRole.MANAGER,
        tokenHash: inviteHash,
        invitedById: user.id,
        expiresAt,
      },
    });
    await expect(
      prisma.invitation.create({
        data: {
          farmId: farm.id,
          email: 'second@farm.test',
          role: UserRole.MANAGER,
          tokenHash: inviteHash,
          invitedById: user.id,
          expiresAt,
        },
      }),
    ).rejects.toThrow();
  });

  it('enforces case-insensitive partial unique farm unit name per farm and type', async () => {
    const farmA = await createFarm();
    const farmB = await createFarm();

    const first = await prisma.farmUnit.create({
      data: {
        farmId: farmA.id,
        type: FarmUnitType.PLOT,
        name: 'East Block',
      },
    });

    await expect(
      prisma.farmUnit.create({
        data: {
          farmId: farmA.id,
          type: FarmUnitType.PLOT,
          name: 'east block',
        },
      }),
    ).rejects.toThrow();

    // Allowed in a different farm
    const otherFarmUnit = await prisma.farmUnit.create({
      data: {
        farmId: farmB.id,
        type: FarmUnitType.PLOT,
        name: 'east block',
      },
    });
    expect(otherFarmUnit.farmId).toBe(farmB.id);

    // Allowed after the first unit is soft-deleted
    await prisma.farmUnit.update({
      where: { id: first.id },
      data: { deletedAt: new Date() },
    });

    const recreated = await prisma.farmUnit.create({
      data: {
        farmId: farmA.id,
        type: FarmUnitType.PLOT,
        name: 'EAST BLOCK',
      },
    });
    expect(recreated.id).not.toBe(first.id);
  });

  it('rejects cross-tenant foreign keys on refresh tokens, password reset tokens, and invitations', async () => {
    const farmA = await createFarm();
    const farmB = await createFarm();
    const userA = await createUser(farmA.id);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

    await expect(
      prisma.refreshToken.createMany({
        data: [
          {
            farmId: farmB.id,
            userId: userA.id,
            tokenHash: `cross-refresh-${randomUUID()}`,
            familyId: randomUUID(),
            expiresAt,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.passwordResetToken.createMany({
        data: [
          {
            farmId: farmB.id,
            userId: userA.id,
            tokenHash: `cross-reset-${randomUUID()}`,
            expiresAt,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.invitation.createMany({
        data: [
          {
            farmId: farmB.id,
            email: 'cross@farm.test',
            role: UserRole.WORKER,
            tokenHash: `cross-invite-${randomUUID()}`,
            invitedById: userA.id,
            expiresAt,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('enforces CHECK constraints on users, farm_units, and farms', async () => {
    const farm = await createFarm();

    await expect(
      createUser(farm.id, {
        failedLoginAttempts: -1,
      }),
    ).rejects.toThrow(/check constraint|violates|append-only/i);

    await expect(
      prisma.farmUnit.create({
        data: {
          farmId: farm.id,
          type: FarmUnitType.PLOT,
          name: 'Zero Area Plot',
          area: new Prisma.Decimal('0'),
          areaUnit: AreaUnit.HECTARE,
        },
      }),
    ).rejects.toThrow(/check constraint|violates|append-only/i);

    await expect(
      prisma.farmUnit.create({
        data: {
          farmId: farm.id,
          type: FarmUnitType.PEN,
          name: 'Negative Capacity Pen',
          capacity: 0,
        },
      }),
    ).rejects.toThrow(/check constraint|violates|append-only/i);

    await expect(
      createFarm({
        currency: 'GH',
      }),
    ).rejects.toThrow(/check constraint|violates|append-only/i);
  });

  it('allows inserting into audit_log and rejects UPDATE and DELETE via trigger', async () => {
    const entry = await prisma.auditLog.create({
      data: {
        action: 'STOCK_OUT_CREATED',
        entityType: 'stock_movement',
        metadata: { reason: 'Initial audit test' },
      },
    });

    expect(entry.farmId).toBeNull();
    expect(entry.userId).toBeNull();

    await expect(
      prisma.$executeRaw`UPDATE audit_log SET action = 'TAMPERED' WHERE id = ${entry.id}::uuid`,
    ).rejects.toThrow(/check constraint|violates|append-only/i);

    await expect(
      prisma.$executeRaw`DELETE FROM audit_log WHERE id = ${entry.id}::uuid`,
    ).rejects.toThrow(/check constraint|violates|append-only/i);
  });

  it('restricts deleting a farm that has a user', async () => {
    const farm = await createFarm();
    await createUser(farm.id);

    await expect(
      prisma.farm.delete({
        where: { id: farm.id },
      }),
    ).rejects.toThrow();
  });
});
