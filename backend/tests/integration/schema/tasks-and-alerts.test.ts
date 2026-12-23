import {
  AlertType,
  FarmUnitType,
  HealthRecordStatus,
  HealthRecordType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UserRole,
} from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createAlert,
  createAnimalBatch,
  createCropCycle,
  createFarm,
  createFarmUnit,
  createHealthRecord,
  createTask,
  createUser,
} from '../../helpers/factories.js';

describe('tasks and alerts schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates assigned, unassigned, batch-linked, and vaccination-linked tasks plus alerts', async () => {
    const farm = await createFarm();
    const owner = await createUser(farm.id, { role: UserRole.OWNER });
    const worker = await createUser(farm.id, { role: UserRole.WORKER });

    const assigned = await createTask(farm.id, owner.id, {
      title: 'Weed the north plot',
      assignedToId: worker.id,
      priority: TaskPriority.HIGH,
    });

    const unassigned = await createTask(farm.id, owner.id, {
      title: 'Order feed',
    });

    const batch = await createAnimalBatch(farm.id, owner.id);
    const scheduled = await createHealthRecord(farm.id, batch.id, owner.id, {
      type: HealthRecordType.VACCINATION,
      status: HealthRecordStatus.SCHEDULED,
      title: 'Newcastle',
      scheduledDate: new Date('2026-03-08'),
      administeredDate: null,
    });

    const batchTask = await createTask(farm.id, owner.id, {
      title: 'Vaccinate batch',
      type: TaskType.VACCINATION,
      animalBatchId: batch.id,
      healthRecordId: scheduled.id,
      dueDate: new Date('2026-03-08'),
    });

    const completed = await createTask(farm.id, owner.id, {
      title: 'Clean pens',
      status: TaskStatus.DONE,
      completedAt: new Date('2026-03-02T10:00:00Z'),
      completedById: worker.id,
    });

    const alert = await createAlert(farm.id, worker.id, {
      type: AlertType.TASK_ASSIGNED,
      title: 'New task assigned',
      message: 'You have been assigned a new task.',
      entityType: 'task',
      entityId: assigned.id,
      dedupeKey: `TASK_ASSIGNED:${assigned.id}:${worker.id}`,
    });

    expect(assigned.assignedToId).toBe(worker.id);
    expect(assigned.status).toBe(TaskStatus.PENDING);
    expect(assigned.priority).toBe(TaskPriority.HIGH);
    expect(unassigned.assignedToId).toBeNull();
    expect(unassigned.type).toBe(TaskType.GENERAL);
    expect(batchTask.animalBatchId).toBe(batch.id);
    expect(batchTask.healthRecordId).toBe(scheduled.id);
    expect(completed.completedAt).not.toBeNull();
    expect(alert.userId).toBe(worker.id);
    expect(alert.readAt).toBeNull();
    expect(alert.emailSentAt).toBeNull();
  });

  it('enforces tasks and alerts CHECK constraints', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);
    const batch = await createAnimalBatch(farm.id, user.id);

    // DONE without completedAt
    await expect(
      createTask(farm.id, user.id, {
        status: TaskStatus.DONE,
        completedAt: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // completedAt on a non-DONE task
    await expect(
      createTask(farm.id, user.id, {
        status: TaskStatus.IN_PROGRESS,
        completedAt: new Date('2026-03-02T10:00:00Z'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // completedById without completedAt
    await expect(
      createTask(farm.id, user.id, {
        status: TaskStatus.PENDING,
        completedById: user.id,
        completedAt: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Linked to both a crop cycle and an animal batch
    await expect(
      createTask(farm.id, user.id, {
        cropCycleId: cycle.id,
        animalBatchId: batch.id,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Empty alert dedupeKey
    await expect(
      createAlert(farm.id, user.id, {
        dedupeKey: '',
      }),
    ).rejects.toThrow(/check constraint|violates/i);
  });

  it('enforces unique health record link on tasks and dedupe per user on alerts', async () => {
    const farm = await createFarm();
    const owner = await createUser(farm.id, { role: UserRole.OWNER });
    const worker = await createUser(farm.id, { role: UserRole.WORKER });
    const batch = await createAnimalBatch(farm.id, owner.id);
    const scheduled = await createHealthRecord(farm.id, batch.id, owner.id, {
      type: HealthRecordType.VACCINATION,
      status: HealthRecordStatus.SCHEDULED,
      title: 'Gumboro',
      scheduledDate: new Date('2026-03-15'),
      administeredDate: null,
    });

    await createTask(farm.id, owner.id, {
      healthRecordId: scheduled.id,
    });

    // Second task for the same health record rejected
    await expect(
      createTask(farm.id, owner.id, {
        healthRecordId: scheduled.id,
      }),
    ).rejects.toThrow();

    const dedupeKey = 'LOW_STOCK:feed-1:2026-03-01';
    await createAlert(farm.id, owner.id, { dedupeKey });

    // Duplicate (userId, dedupeKey) rejected
    await expect(createAlert(farm.id, owner.id, { dedupeKey })).rejects.toThrow();

    // Same dedupeKey for a different user is allowed (one row per recipient)
    const workerAlert = await createAlert(farm.id, worker.id, { dedupeKey });
    expect(workerAlert.userId).toBe(worker.id);
    expect(workerAlert.dedupeKey).toBe(dedupeKey);
  });

  it('rejects cross-tenant task and alert references', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const plotA = await createFarmUnit(farmA.id, { type: FarmUnitType.PLOT });
    const cycleA = await createCropCycle(farmA.id, plotA.id, userA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const healthA = await createHealthRecord(farmA.id, batchA.id, userA.id, {
      type: HealthRecordType.VACCINATION,
      status: HealthRecordStatus.SCHEDULED,
      title: 'Cross Vaccine',
      scheduledDate: new Date('2026-03-08'),
      administeredDate: null,
    });

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);

    // Task assigned to another farm's user
    await expect(
      createTask(farmB.id, userB.id, {
        assignedToId: userA.id,
      }),
    ).rejects.toThrow();

    // Task linked to another farm's animal batch
    await expect(
      createTask(farmB.id, userB.id, {
        animalBatchId: batchA.id,
      }),
    ).rejects.toThrow();

    // Task linked to another farm's crop cycle
    await expect(
      createTask(farmB.id, userB.id, {
        cropCycleId: cycleA.id,
      }),
    ).rejects.toThrow();

    // Task linked to another farm's health record
    await expect(
      createTask(farmB.id, userB.id, {
        healthRecordId: healthA.id,
      }),
    ).rejects.toThrow();

    // Alert for another farm's user
    await expect(
      createAlert(farmB.id, userA.id, {
        dedupeKey: 'CROSS_TENANT:1:2026-03-01',
      }),
    ).rejects.toThrow();
  });

  it('restricts deleting a user that has tasks or alerts', async () => {
    const farm = await createFarm();
    const taskOwner = await createUser(farm.id);
    const alertRecipient = await createUser(farm.id);

    await createTask(farm.id, taskOwner.id);

    await expect(
      prisma.user.delete({
        where: { id: taskOwner.id },
      }),
    ).rejects.toThrow();

    await createAlert(farm.id, alertRecipient.id);

    await expect(
      prisma.user.delete({
        where: { id: alertRecipient.id },
      }),
    ).rejects.toThrow();
  });
});
