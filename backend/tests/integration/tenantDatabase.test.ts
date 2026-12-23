import { randomUUID } from 'node:crypto';
import { FarmUnitType, MeasureUnit, Prisma, ProductType, StockMovementType } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { tenantDb } from '../../src/config/tenantDatabase.js';
import { TenantViolationError } from '../../src/utils/tenantErrors.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';
import {
  createAlert,
  createAnimalBatch,
  createCropCycle,
  createExpense,
  createExpenseCategory,
  createFarm,
  createFarmUnit,
  createInventoryItem,
  createSale,
  createStockMovement,
  createTask,
  createUser,
} from '../helpers/factories.js';

const prisma = getTestPrisma();

/**
 * Prisma's generated create input types still require `farmId` because they do not
 * know about the runtime tenant extension. Tests that prove farmId injection
 * intentionally omit it, so this helper isolates the necessary cast.
 */
function withInjectedFarmId<T>(data: Record<string, unknown>): T {
  return data as T;
}

async function seedFarm(label: string) {
  const farm = await createFarm({ name: `${label} Farm` });
  const suffix = randomUUID();
  const user = await createUser(farm.id, {
    email: `${label.toLowerCase()}-${suffix}@test.local`,
  });
  const plot = await createFarmUnit(farm.id, { name: `${label} Plot` });
  const cycle = await createCropCycle(farm.id, plot.id, user.id, {
    name: `${label} Cycle`,
  });
  const batch = await createAnimalBatch(farm.id, user.id, {
    name: `${label} Batch`,
  });
  const item = await createInventoryItem(farm.id, { name: `${label} Feed` });
  const movement = await createStockMovement(farm.id, item.id, user.id);
  const category = await createExpenseCategory(farm.id, {
    name: `${label} Category`,
  });
  const expenseAmount = new Prisma.Decimal(label === 'A' ? '100.00' : '500.00');
  const expense = await createExpense(
    farm.id,
    category.id,
    user.id,
    {
      description: `${label} Expense`,
      amount: expenseAmount,
    },
    [{ cropCycleId: cycle.id, amount: expenseAmount }],
  );
  const sale = await createSale(farm.id, user.id, {
    description: `${label} Sale`,
    unitPrice: new Prisma.Decimal(label === 'A' ? '20.00' : '90.00'),
    totalAmount: new Prisma.Decimal(label === 'A' ? '200.00' : '900.00'),
  });
  const task = await createTask(farm.id, user.id, { title: `${label} Task` });
  const alert = await createAlert(farm.id, user.id);

  return { farm, user, plot, cycle, batch, item, movement, category, expense, sale, task, alert };
}

type SeededFarm = Awaited<ReturnType<typeof seedFarm>>;

describe('tenant database client (integration)', () => {
  let farmA: SeededFarm;
  let farmB: SeededFarm;

  beforeEach(async () => {
    await resetDatabase();
    farmA = await seedFarm('A');
    farmB = await seedFarm('B');
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('never returns or includes another farm data for reads', async () => {
    const dbA = tenantDb(farmA.farm.id);

    const lists = await Promise.all([
      dbA.user.findMany({ select: { id: true, farmId: true } }),
      dbA.farmUnit.findMany({ select: { id: true, farmId: true } }),
      dbA.cropCycle.findMany({ select: { id: true, farmId: true } }),
      dbA.animalBatch.findMany({ select: { id: true, farmId: true } }),
      dbA.inventoryItem.findMany({ select: { id: true, farmId: true } }),
      dbA.stockMovement.findMany({ select: { id: true, farmId: true } }),
      dbA.expense.findMany({ select: { id: true, farmId: true } }),
      dbA.sale.findMany({ select: { id: true, farmId: true } }),
      dbA.task.findMany({ select: { id: true, farmId: true } }),
    ]);

    for (const rows of lists) {
      expect(rows).toHaveLength(1);
      expect(rows[0]?.farmId).toBe(farmA.farm.id);
      expect(rows[0]?.id).not.toBe(farmB.plot.id);
    }

    const firstByBId = await dbA.farmUnit.findFirst({ where: { id: farmB.plot.id } });
    expect(firstByBId).toBeNull();

    const firstOrdered = await dbA.farmUnit.findFirst({ orderBy: { createdAt: 'desc' } });
    expect(firstOrdered?.farmId).toBe(farmA.farm.id);

    const uniqueB = await dbA.farmUnit.findUnique({ where: { id: farmB.plot.id } });
    expect(uniqueB).toBeNull();

    await expect(
      dbA.farmUnit.findUniqueOrThrow({ where: { id: farmB.plot.id } }),
    ).rejects.toMatchObject({ code: 'P2025' });
    await expect(
      dbA.farmUnit.findFirstOrThrow({ where: { id: farmB.plot.id } }),
    ).rejects.toMatchObject({ code: 'P2025' });

    expect(await dbA.farmUnit.count()).toBe(1);
    expect(await dbA.farmUnit.count({ where: { id: farmB.plot.id } })).toBe(0);

    const salesAggregate = await dbA.sale.aggregate({
      _sum: { totalAmount: true },
      _count: { _all: true },
    });
    expect(salesAggregate._sum.totalAmount?.toNumber()).toBe(200);
    expect(salesAggregate._count._all).toBe(1);

    const grouped = await dbA.task.groupBy({
      by: ['farmId'],
      _count: { _all: true },
    });
    expect(grouped).toEqual([{ farmId: farmA.farm.id, _count: { _all: 1 } }]);
  });

  it('cannot update or delete another farm row by id', async () => {
    const dbA = tenantDb(farmA.farm.id);

    await expect(
      dbA.alert.update({
        where: { id: farmB.alert.id },
        data: { title: 'Hijacked' },
      }),
    ).rejects.toMatchObject({ code: 'P2025' });

    const alertUpdateMany = await dbA.alert.updateMany({
      where: { id: farmB.alert.id },
      data: { title: 'Hijacked' },
    });
    expect(alertUpdateMany.count).toBe(0);

    await expect(
      dbA.task.update({
        where: { id: farmB.task.id },
        data: { title: 'Hijacked' },
      }),
    ).rejects.toMatchObject({ code: 'P2025' });

    const taskUpdateMany = await dbA.task.updateMany({
      where: { id: farmB.task.id },
      data: { title: 'Hijacked' },
    });
    expect(taskUpdateMany.count).toBe(0);

    await expect(dbA.alert.delete({ where: { id: farmB.alert.id } })).rejects.toMatchObject({
      code: 'P2025',
    });

    const rawAlertB = await prisma.alert.findUnique({ where: { id: farmB.alert.id } });
    expect(rawAlertB?.title).toBe(farmB.alert.title);
    const rawTaskB = await prisma.task.findUnique({ where: { id: farmB.task.id } });
    expect(rawTaskB?.title).toBe(farmB.task.title);
  });

  it('sets farmId on create and createMany and rejects another farm farmId', async () => {
    const dbA = tenantDb(farmA.farm.id);

    const created = await dbA.task.create({
      data: withInjectedFarmId<Prisma.TaskUncheckedCreateInput>({
        title: 'Created by tenant client',
        dueDate: new Date('2026-04-01'),
        createdById: farmA.user.id,
      }),
    });
    expect(created.farmId).toBe(farmA.farm.id);

    const conflictingTitle = `Conflict ${randomUUID()}`;
    await expect(
      dbA.task.create({
        data: {
          title: conflictingTitle,
          dueDate: new Date('2026-04-01'),
          createdById: farmA.user.id,
          farmId: farmB.farm.id,
        },
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
    expect(await prisma.task.findMany({ where: { title: conflictingTitle } })).toHaveLength(0);

    const prefix = `Bulk ${randomUUID()}`;
    const result = await dbA.task.createMany({
      data: [
        withInjectedFarmId<Prisma.TaskCreateManyInput>({
          title: `${prefix} 1`,
          dueDate: new Date('2026-04-01'),
          createdById: farmA.user.id,
        }),
        withInjectedFarmId<Prisma.TaskCreateManyInput>({
          title: `${prefix} 2`,
          dueDate: new Date('2026-04-02'),
          createdById: farmA.user.id,
        }),
      ],
    });
    expect(result.count).toBe(2);

    const rawRows = await prisma.task.findMany({
      where: { title: { startsWith: prefix } },
    });
    expect(rawRows).toHaveLength(2);
    expect(rawRows.every((row) => row.farmId === farmA.farm.id)).toBe(true);
  });

  it('hides soft-deleted rows by default, shows them with includeDeleted, and blocks updates', async () => {
    const dbA = tenantDb(farmA.farm.id);
    const deletedAt = new Date();
    await prisma.task.update({
      where: { id: farmA.task.id },
      data: { deletedAt },
    });

    expect(await dbA.task.findMany()).toEqual([]);
    expect(await dbA.task.findUnique({ where: { id: farmA.task.id } })).toBeNull();
    expect(await dbA.task.count()).toBe(0);

    const dbIncludingDeleted = tenantDb(farmA.farm.id, { includeDeleted: true });
    const visible = await dbIncludingDeleted.task.findMany();
    expect(visible.map((task) => task.id)).toEqual([farmA.task.id]);
    expect(visible.every((task) => task.farmId === farmA.farm.id)).toBe(true);
    expect(
      await dbIncludingDeleted.task.findUnique({ where: { id: farmA.task.id } }),
    ).not.toBeNull();

    await expect(
      dbA.task.update({
        where: { id: farmA.task.id },
        data: { title: 'Edited while deleted' },
      }),
    ).rejects.toMatchObject({ code: 'P2025' });

    const updateManyResult = await dbA.task.updateMany({
      where: { id: farmA.task.id },
      data: { title: 'Edited while deleted' },
    });
    expect(updateManyResult.count).toBe(0);

    const rawUnchanged = await prisma.task.findUnique({ where: { id: farmA.task.id } });
    expect(rawUnchanged?.title).toBe(farmA.task.title);
    expect(rawUnchanged?.deletedAt).not.toBeNull();

    const updatedWithDeleted = await dbIncludingDeleted.task.update({
      where: { id: farmA.task.id },
      data: { title: 'Edited with includeDeleted' },
    });
    expect(updatedWithDeleted.title).toBe('Edited with includeDeleted');
  });

  it('blocks append-only updates and deletes while allowing creates', async () => {
    const dbA = tenantDb(farmA.farm.id);

    await expect(
      dbA.stockMovement.update({
        where: { id: farmA.movement.id },
        data: { reason: 'changed' },
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
    await expect(
      dbA.stockMovement.delete({ where: { id: farmA.movement.id } }),
    ).rejects.toBeInstanceOf(TenantViolationError);

    await expect(
      dbA.expense.update({
        where: { id: farmA.expense.id },
        data: { description: 'changed' },
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
    await expect(dbA.expense.delete({ where: { id: farmA.expense.id } })).rejects.toBeInstanceOf(
      TenantViolationError,
    );

    const allocationId = farmA.expense.allocations[0]?.id;
    expect(allocationId).toBeDefined();
    await expect(
      dbA.expenseAllocation.update({
        where: { id: allocationId ?? '' },
        data: { amount: new Prisma.Decimal('1.00') },
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
    await expect(
      dbA.expenseAllocation.delete({ where: { id: allocationId ?? '' } }),
    ).rejects.toBeInstanceOf(TenantViolationError);

    await expect(
      dbA.sale.update({
        where: { id: farmA.sale.id },
        data: { description: 'changed' },
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
    await expect(dbA.sale.delete({ where: { id: farmA.sale.id } })).rejects.toBeInstanceOf(
      TenantViolationError,
    );

    const newMovement = await dbA.stockMovement.create({
      data: withInjectedFarmId<Prisma.StockMovementUncheckedCreateInput>({
        inventoryItemId: farmA.item.id,
        performedById: farmA.user.id,
        type: StockMovementType.STOCK_IN,
        quantityDelta: new Prisma.Decimal('5.000'),
        unitCost: new Prisma.Decimal('4.0000'),
        totalCost: new Prisma.Decimal('20.00'),
        balanceAfter: new Prisma.Decimal('5.000'),
        averageCostAfter: new Prisma.Decimal('4.0000'),
      }),
    });
    expect(newMovement.farmId).toBe(farmA.farm.id);

    const newSale = await dbA.sale.create({
      data: withInjectedFarmId<Prisma.SaleUncheckedCreateInput>({
        createdById: farmA.user.id,
        productType: ProductType.CROP_PRODUCE,
        quantity: new Prisma.Decimal('2.000'),
        unit: MeasureUnit.KG,
        unitPrice: new Prisma.Decimal('10.00'),
        totalAmount: new Prisma.Decimal('20.00'),
        saleDate: new Date('2026-04-01'),
      }),
    });
    expect(newSale.farmId).toBe(farmA.farm.id);

    const newExpense = await dbA.expense.create({
      data: withInjectedFarmId<Prisma.ExpenseUncheckedCreateInput>({
        categoryId: farmA.category.id,
        createdById: farmA.user.id,
        description: 'Tenant-created expense',
        amount: new Prisma.Decimal('50.00'),
        expenseDate: new Date('2026-04-01'),
      }),
    });
    expect(newExpense.farmId).toBe(farmA.farm.id);

    const newAllocation = await dbA.expenseAllocation.create({
      data: withInjectedFarmId<Prisma.ExpenseAllocationUncheckedCreateInput>({
        expenseId: newExpense.id,
        cropCycleId: farmA.cycle.id,
        amount: new Prisma.Decimal('50.00'),
      }),
    });
    expect(newAllocation.farmId).toBe(farmA.farm.id);
  });

  it('blocks hard delete on non-allowed models and allows Alert hard delete', async () => {
    const dbA = tenantDb(farmA.farm.id);

    await expect(dbA.inventoryItem.delete({ where: { id: farmA.item.id } })).rejects.toBeInstanceOf(
      TenantViolationError,
    );
    await expect(dbA.inventoryItem.deleteMany({ where: { id: farmA.item.id } })).rejects.toThrow(
      /soft-delete/i,
    );

    const deletedAlert = await dbA.alert.delete({ where: { id: farmA.alert.id } });
    expect(deletedAlert.id).toBe(farmA.alert.id);
    expect(await prisma.alert.findUnique({ where: { id: farmA.alert.id } })).toBeNull();
    expect(await prisma.alert.findUnique({ where: { id: farmB.alert.id } })).not.toBeNull();
  });

  it('scopes interactive transactions and commits and rolls back atomically', async () => {
    const dbA = tenantDb(farmA.farm.id);
    const firstTitle = `Tx ${randomUUID()}`;
    const secondTitle = `Tx ${randomUUID()}`;

    const created = await dbA.$transaction(async (tx) => {
      expect(await tx.task.findUnique({ where: { id: farmB.task.id } })).toBeNull();
      expect(await tx.task.count()).toBe(1);

      const blockedUpdate = await tx.alert.updateMany({
        where: { id: farmB.alert.id },
        data: { title: 'Hijacked' },
      });
      expect(blockedUpdate.count).toBe(0);

      const first = await tx.task.create({
        data: withInjectedFarmId<Prisma.TaskUncheckedCreateInput>({
          title: firstTitle,
          dueDate: new Date('2026-04-02'),
          createdById: farmA.user.id,
        }),
      });
      const second = await tx.task.create({
        data: withInjectedFarmId<Prisma.TaskUncheckedCreateInput>({
          title: secondTitle,
          dueDate: new Date('2026-04-03'),
          createdById: farmA.user.id,
        }),
      });

      return [first, second];
    });

    expect(created.map((task) => task.farmId)).toEqual([farmA.farm.id, farmA.farm.id]);

    const rawCommitted = await prisma.task.findMany({
      where: { title: { in: [firstTitle, secondTitle] } },
    });
    expect(rawCommitted).toHaveLength(2);
    expect(rawCommitted.every((task) => task.farmId === farmA.farm.id)).toBe(true);

    const rollbackTitle = `Rollback ${randomUUID()}`;
    await expect(
      dbA.$transaction(async (tx) => {
        await tx.task.create({
          data: withInjectedFarmId<Prisma.TaskUncheckedCreateInput>({
            title: rollbackTitle,
            dueDate: new Date('2026-04-04'),
            createdById: farmA.user.id,
          }),
        });
        throw new Error('rollback test');
      }),
    ).rejects.toThrow('rollback test');

    expect(await prisma.task.findMany({ where: { title: rollbackTitle } })).toHaveLength(0);

    await expect(
      dbA.$transaction(async (tx) => {
        await tx.task.create({
          data: {
            title: `Bad ${randomUUID()}`,
            dueDate: new Date('2026-04-05'),
            createdById: farmA.user.id,
            farmId: farmB.farm.id,
          },
        });
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
  });

  it('blocks raw SQL on the tenant client and inside transactions', async () => {
    const dbA = tenantDb(farmA.farm.id);

    expect(() => dbA.$queryRaw`SELECT 1`).toThrow(TenantViolationError);
    expect(() => dbA.$queryRawUnsafe('SELECT 1')).toThrow(TenantViolationError);
    expect(() => dbA.$executeRaw`SELECT 1`).toThrow(TenantViolationError);
    expect(() => dbA.$executeRawUnsafe('SELECT 1')).toThrow(TenantViolationError);

    await expect(
      dbA.$transaction(async (tx) => {
        await tx.$queryRawUnsafe('SELECT 1');
      }),
    ).rejects.toBeInstanceOf(TenantViolationError);
  });

  it('rejects nested creates without a matching farmId at the database', async () => {
    const dbA = tenantDb(farmA.farm.id);
    const name = `Nested ${randomUUID()}`;

    await expect(
      dbA.farmUnit.create({
        data: withInjectedFarmId<Prisma.FarmUnitUncheckedCreateInput>({
          type: FarmUnitType.PLOT,
          name,
          cropCycles: {
            create: {
              name: 'Nested Cycle',
              cropName: 'Maize',
              createdById: farmB.user.id,
            },
          },
        }),
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    expect(await prisma.farmUnit.findFirst({ where: { name } })).toBeNull();
  });
});
