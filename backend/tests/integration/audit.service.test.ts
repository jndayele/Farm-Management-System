import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { tenantDb } from '../../src/config/tenantDatabase.js';
import { AUDIT_ACTIONS } from '../../src/constants/auditActions.js';
import { recordAudit } from '../../src/services/audit.service.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import { createFarm, createUser } from '../helpers/factories.js';

describe('audit service (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('writes an audit row with redacted payloads and context fields', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);

    await recordAudit({
      action: AUDIT_ACTIONS.PASSWORD_CHANGED,
      farmId: farm.id,
      userId: user.id,
      entityType: 'user',
      entityId: user.id,
      before: { name: user.firstName, passwordHash: 'old-hash' },
      after: { name: 'Updated', apiKey: 'new-key' },
      metadata: {
        nested: { token: 'raw-token', reason: 'test' },
        password: 'plain-password',
      },
      context: {
        ipAddress: '10.0.0.5',
        userAgent: 'integration-agent',
        requestId: 'req-integration-1',
      },
    });

    const row = await prisma.auditLog.findFirstOrThrow({
      where: { farmId: farm.id, action: AUDIT_ACTIONS.PASSWORD_CHANGED },
    });

    expect(row.userId).toBe(user.id);
    expect(row.entityType).toBe('user');
    expect(row.entityId).toBe(user.id);
    expect(row.before).toEqual({ name: user.firstName, passwordHash: '[REDACTED]' });
    expect(row.after).toEqual({ name: 'Updated', apiKey: '[REDACTED]' });
    expect(row.metadata).toEqual({
      nested: { token: '[REDACTED]', reason: 'test' },
      password: '[REDACTED]',
    });
    expect(row.ipAddress).toBe('10.0.0.5');
    expect(row.userAgent).toBe('integration-agent');
    expect(row.requestId).toBe('req-integration-1');
  });

  it('writes a pre-farm event with farmId null', async () => {
    await recordAudit({
      action: AUDIT_ACTIONS.LOGIN_FAILED,
      entityType: 'user',
      metadata: { reason: 'invalid_credentials' },
    });

    const row = await prisma.auditLog.findFirstOrThrow({
      where: { action: AUDIT_ACTIONS.LOGIN_FAILED },
    });

    expect(row.farmId).toBeNull();
    expect(row.userId).toBeNull();
    expect(row.metadata).toEqual({ reason: 'invalid_credentials' });
  });

  it('writes inside a tenant transaction and commits with the business write', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const db = tenantDb(farm.id);

    const taskId = await db.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          farmId: farm.id,
          title: `Audited ${randomUUID()}`,
          dueDate: new Date('2026-04-01'),
          createdById: user.id,
        },
      });
      await recordAudit(
        {
          action: AUDIT_ACTIONS.INVITATION_CREATED,
          farmId: farm.id,
          userId: user.id,
          entityType: 'task',
          entityId: task.id,
          after: { title: task.title },
        },
        tx,
      );
      return task.id;
    });

    expect(await prisma.task.findUnique({ where: { id: taskId } })).not.toBeNull();
    expect(
      await prisma.auditLog.count({
        where: { farmId: farm.id, entityType: 'task', entityId: taskId },
      }),
    ).toBe(1);
  });

  it('rolls back the audit row together with a failing business write', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const db = tenantDb(farm.id);
    const title = `Rollback ${randomUUID()}`;

    await expect(
      db.$transaction(async (tx) => {
        const task = await tx.task.create({
          data: {
            farmId: farm.id,
            title,
            dueDate: new Date('2026-04-01'),
            createdById: user.id,
          },
        });

        await recordAudit(
          {
            action: AUDIT_ACTIONS.PERMISSION_DENIED,
            farmId: farm.id,
            userId: user.id,
            entityType: 'task',
            entityId: task.id,
            metadata: { title },
          },
          tx,
        );

        await tx.task.create({
          data: {
            farmId: farm.id,
            title: `${title} invalid`,
            dueDate: new Date('2026-04-01'),
            createdById: randomUUID(),
          },
        });
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    expect(await prisma.task.count({ where: { farmId: farm.id } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { farmId: farm.id } })).toBe(0);
  });

  it('rejects raw UPDATE and DELETE on audit_log rows', async () => {
    const farm = await createFarm();

    await recordAudit({
      action: AUDIT_ACTIONS.LOGOUT,
      farmId: farm.id,
      entityType: 'user',
    });

    const row = await prisma.auditLog.findFirstOrThrow({ where: { farmId: farm.id } });

    await expect(prisma.$executeRaw`
      UPDATE audit_log SET action = 'TAMPERED' WHERE id = ${row.id}::uuid
    `).rejects.toThrow(/append-only/i);
    await expect(prisma.$executeRaw`
      DELETE FROM audit_log WHERE id = ${row.id}::uuid
    `).rejects.toThrow(/append-only/i);

    const unchanged = await prisma.auditLog.findUniqueOrThrow({ where: { id: row.id } });
    expect(unchanged.action).toBe(AUDIT_ACTIONS.LOGOUT);
  });
});
