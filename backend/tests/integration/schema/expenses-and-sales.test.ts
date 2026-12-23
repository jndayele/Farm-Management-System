import { FarmUnitType, MeasureUnit, Prisma, ProductType } from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createAnimal,
  createAnimalBatch,
  createCropCycle,
  createExpense,
  createExpenseCategory,
  createFarm,
  createFarmUnit,
  createSale,
  createUser,
} from '../../helpers/factories.js';

describe('expenses and sales schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates single-target, split, overhead, and reversal expenses plus sales and reversal sales', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);
    const batch = await createAnimalBatch(farm.id, user.id);
    const category = await createExpenseCategory(farm.id, { name: 'Labour', isSystem: true });

    // Single allocation to a crop cycle
    const single = await createExpense(
      farm.id,
      category.id,
      user.id,
      {
        description: 'Weeding labour',
        amount: new Prisma.Decimal('150.00'),
      },
      [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('150.00'),
        },
      ],
    );

    // Split equally across cycle and batch
    const split = await createExpense(
      farm.id,
      category.id,
      user.id,
      {
        description: 'Shared transport',
        amount: new Prisma.Decimal('200.00'),
      },
      [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('100.00'),
        },
        {
          animalBatchId: batch.id,
          amount: new Prisma.Decimal('100.00'),
        },
      ],
    );

    // Overhead expense with zero allocations
    const overhead = await createExpense(farm.id, category.id, user.id, {
      description: 'Farm security',
      amount: new Prisma.Decimal('500.00'),
    });

    // Reversal expense with negated allocations
    const reversedExpense = await createExpense(
      farm.id,
      category.id,
      user.id,
      {
        description: 'Reversal: shared transport',
        amount: new Prisma.Decimal('-200.00'),
        reversalOfId: split.id,
        reversalReason: 'Entered twice',
      },
      [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('-100.00'),
        },
        {
          animalBatchId: batch.id,
          amount: new Prisma.Decimal('-100.00'),
        },
      ],
    );

    // Sale and reversal sale
    const sale = await createSale(farm.id, user.id, {
      productType: ProductType.EGGS,
      animalBatchId: batch.id,
      quantity: new Prisma.Decimal('10.000'),
      unit: MeasureUnit.CRATE,
      unitPrice: new Prisma.Decimal('45.00'),
      totalAmount: new Prisma.Decimal('450.00'),
      withdrawalOverrideReason: 'Approved by vet',
      withdrawalOverriddenById: user.id,
    });

    const reversedSale = await createSale(farm.id, user.id, {
      productType: ProductType.EGGS,
      animalBatchId: batch.id,
      quantity: new Prisma.Decimal('-10.000'),
      unit: MeasureUnit.CRATE,
      unitPrice: new Prisma.Decimal('45.00'),
      totalAmount: new Prisma.Decimal('-450.00'),
      reversalOfId: sale.id,
      reversalReason: 'Order cancelled',
    });

    expect(single.allocations).toHaveLength(1);
    expect(split.allocations).toHaveLength(2);
    expect(overhead.allocations).toHaveLength(0);
    expect(reversedExpense.reversalOfId).toBe(split.id);
    expect(reversedSale.reversalOfId).toBe(sale.id);
  });

  it('enforces CHECK, unique, sign, deferred total, and reversal guards', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);
    const batch = await createAnimalBatch(farm.id, user.id);
    const category = await createExpenseCategory(farm.id, { name: 'Fuel' });

    // Zero and negative original expense amount rejected
    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('0.00') }),
    ).rejects.toThrow(/check constraint|violates/i);

    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('-10.00') }),
    ).rejects.toThrow(/check constraint|violates/i);

    const originalExpense = await createExpense(farm.id, category.id, user.id, {
      amount: new Prisma.Decimal('100.00'),
    });

    // Reversal with positive amount rejected (caught by reversal trigger before CHECK in PostgreSQL)
    await expect(
      createExpense(farm.id, category.id, user.id, {
        amount: new Prisma.Decimal('100.00'),
        reversalOfId: originalExpense.id,
      }),
    ).rejects.toThrow(/check constraint|violates|negated original/i);

    // Allocation with both targets or no target rejected
    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('50.00') }, [
        {
          cropCycleId: cycle.id,
          animalBatchId: batch.id,
          amount: new Prisma.Decimal('50.00'),
        },
      ]),
    ).rejects.toThrow(/check constraint|violates/i);

    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('50.00') }, [
        {
          amount: new Prisma.Decimal('50.00'),
        },
      ]),
    ).rejects.toThrow(/check constraint|violates/i);

    // Allocation sign opposite to expense rejected
    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('50.00') }, [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('-50.00'),
        },
      ]),
    ).rejects.toThrow(/same sign/i);

    // Allocations that do not sum to expense amount rejected at commit
    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('100.00') }, [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('60.00'),
        },
        {
          animalBatchId: batch.id,
          amount: new Prisma.Decimal('30.00'),
        },
      ]),
    ).rejects.toThrow(/allocation total/i);

    // Duplicate allocation of one expense to the same cycle rejected
    await expect(
      createExpense(farm.id, category.id, user.id, { amount: new Prisma.Decimal('100.00') }, [
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('50.00'),
        },
        {
          cropCycleId: cycle.id,
          amount: new Prisma.Decimal('50.00'),
        },
      ]),
    ).rejects.toThrow();

    // Expense reversal that does not negate original exactly rejected
    await expect(
      createExpense(farm.id, category.id, user.id, {
        amount: new Prisma.Decimal('-99.00'),
        reversalOfId: originalExpense.id,
      }),
    ).rejects.toThrow(/negated original/i);

    const validExpenseReversal = await createExpense(farm.id, category.id, user.id, {
      amount: new Prisma.Decimal('-100.00'),
      reversalOfId: originalExpense.id,
    });

    // Reversing the same expense twice rejected
    await expect(
      createExpense(farm.id, category.id, user.id, {
        amount: new Prisma.Decimal('-100.00'),
        reversalOfId: originalExpense.id,
      }),
    ).rejects.toThrow();

    // Reversal of a reversal expense rejected
    await expect(
      createExpense(farm.id, category.id, user.id, {
        amount: new Prisma.Decimal('-100.00'),
        reversalOfId: validExpenseReversal.id,
      }),
    ).rejects.toThrow(/cannot reverse a reversal/i);

    // Sale with negative unit price rejected
    await expect(
      createSale(farm.id, user.id, {
        unitPrice: new Prisma.Decimal('-5.00'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Override reason without overrider and vice versa rejected
    await expect(
      createSale(farm.id, user.id, {
        withdrawalOverrideReason: 'Urgent order',
        withdrawalOverriddenById: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    await expect(
      createSale(farm.id, user.id, {
        withdrawalOverrideReason: null,
        withdrawalOverriddenById: user.id,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Sale linked to both cycle and batch rejected
    await expect(
      createSale(farm.id, user.id, {
        cropCycleId: cycle.id,
        animalBatchId: batch.id,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    const originalSale = await createSale(farm.id, user.id, {
      quantity: new Prisma.Decimal('5.000'),
      unitPrice: new Prisma.Decimal('20.00'),
      totalAmount: new Prisma.Decimal('100.00'),
    });

    // Sale reversal not negating original exactly rejected
    await expect(
      createSale(farm.id, user.id, {
        quantity: new Prisma.Decimal('-4.000'),
        unitPrice: new Prisma.Decimal('20.00'),
        totalAmount: new Prisma.Decimal('-100.00'),
        reversalOfId: originalSale.id,
      }),
    ).rejects.toThrow(/negated original/i);

    const validSaleReversal = await createSale(farm.id, user.id, {
      quantity: new Prisma.Decimal('-5.000'),
      unitPrice: new Prisma.Decimal('20.00'),
      totalAmount: new Prisma.Decimal('-100.00'),
      reversalOfId: originalSale.id,
    });

    // Reversing the same sale twice rejected
    await expect(
      createSale(farm.id, user.id, {
        quantity: new Prisma.Decimal('-5.000'),
        unitPrice: new Prisma.Decimal('20.00'),
        totalAmount: new Prisma.Decimal('-100.00'),
        reversalOfId: originalSale.id,
      }),
    ).rejects.toThrow();

    // Reversal of a reversal sale rejected
    await expect(
      createSale(farm.id, user.id, {
        quantity: new Prisma.Decimal('-5.000'),
        unitPrice: new Prisma.Decimal('20.00'),
        totalAmount: new Prisma.Decimal('-100.00'),
        reversalOfId: validSaleReversal.id,
      }),
    ).rejects.toThrow(/cannot reverse a reversal/i);
  });

  it('prevents UPDATE and DELETE on expenses, expense_allocations, and sales via append-only triggers', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);
    const category = await createExpenseCategory(farm.id);

    const expense = await createExpense(farm.id, category.id, user.id, {}, [
      { cropCycleId: cycle.id, amount: new Prisma.Decimal('100.00') },
    ]);
    const allocation = expense.allocations[0];
    expect(allocation).toBeDefined();
    const sale = await createSale(farm.id, user.id);

    await expect(
      prisma.$executeRaw`UPDATE expenses SET description = 'tampered' WHERE id = ${expense.id}::uuid`,
    ).rejects.toThrow(/append-only/i);
    await expect(
      prisma.$executeRaw`DELETE FROM expenses WHERE id = ${expense.id}::uuid`,
    ).rejects.toThrow(/append-only/i);

    await expect(
      prisma.$executeRaw`UPDATE expense_allocations SET amount = 1 WHERE id = ${allocation?.id}::uuid`,
    ).rejects.toThrow(/append-only/i);
    await expect(
      prisma.$executeRaw`DELETE FROM expense_allocations WHERE id = ${allocation?.id}::uuid`,
    ).rejects.toThrow(/append-only/i);

    await expect(
      prisma.$executeRaw`UPDATE sales SET description = 'tampered' WHERE id = ${sale.id}::uuid`,
    ).rejects.toThrow(/append-only/i);
    await expect(prisma.$executeRaw`DELETE FROM sales WHERE id = ${sale.id}::uuid`).rejects.toThrow(
      /append-only/i,
    );
  });

  it('rejects cross-tenant foreign keys across expenses, allocations, and sales', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const plotA = await createFarmUnit(farmA.id, { type: FarmUnitType.PLOT });
    const cycleA = await createCropCycle(farmA.id, plotA.id, userA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const animalA = await createAnimal(farmA.id, batchA.id);
    const catA = await createExpenseCategory(farmA.id, { name: 'Utilities' });
    const expA = await createExpense(farmA.id, catA.id, userA.id);
    const saleA = await createSale(farmA.id, userA.id);

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);
    const catB = await createExpenseCategory(farmB.id, { name: 'Utilities' });
    const expB = await createExpense(farmB.id, catB.id, userB.id);

    // Expense with another farm's category
    await expect(
      prisma.expense.createMany({
        data: [
          {
            farmId: farmB.id,
            categoryId: catA.id,
            description: 'Cross Category',
            amount: new Prisma.Decimal('10.00'),
            expenseDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Expense reversal pointing at another farm's expense
    await expect(
      prisma.expense.createMany({
        data: [
          {
            farmId: farmB.id,
            categoryId: catB.id,
            description: 'Cross Reversal',
            amount: new Prisma.Decimal('-100.00'),
            expenseDate: new Date('2026-03-01'),
            reversalOfId: expA.id,
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Allocation pointing at another farm's expense
    await expect(
      prisma.expenseAllocation.createMany({
        data: [
          {
            farmId: farmB.id,
            expenseId: expA.id,
            amount: new Prisma.Decimal('100.00'),
            cropCycleId: cycleA.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Allocation pointing at another farm's cycle
    await expect(
      prisma.expenseAllocation.createMany({
        data: [
          {
            farmId: farmB.id,
            expenseId: expB.id,
            cropCycleId: cycleA.id,
            amount: new Prisma.Decimal('100.00'),
          },
        ],
      }),
    ).rejects.toThrow();

    // Allocation pointing at another farm's batch
    await expect(
      prisma.expenseAllocation.createMany({
        data: [
          {
            farmId: farmB.id,
            expenseId: expB.id,
            animalBatchId: batchA.id,
            amount: new Prisma.Decimal('100.00'),
          },
        ],
      }),
    ).rejects.toThrow();

    // Sale pointing at another farm's cycle, batch, animal, overriding user, or original sale
    await expect(
      prisma.sale.createMany({
        data: [
          {
            farmId: farmB.id,
            productType: ProductType.CROP_PRODUCE,
            cropCycleId: cycleA.id,
            quantity: new Prisma.Decimal('1'),
            unit: MeasureUnit.KG,
            unitPrice: new Prisma.Decimal('10'),
            totalAmount: new Prisma.Decimal('10'),
            saleDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.sale.createMany({
        data: [
          {
            farmId: farmB.id,
            productType: ProductType.MILK,
            animalBatchId: batchA.id,
            quantity: new Prisma.Decimal('1'),
            unit: MeasureUnit.LITRE,
            unitPrice: new Prisma.Decimal('10'),
            totalAmount: new Prisma.Decimal('10'),
            saleDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.sale.createMany({
        data: [
          {
            farmId: farmB.id,
            productType: ProductType.LIVE_ANIMALS,
            animalId: animalA.id,
            quantity: new Prisma.Decimal('1'),
            unit: MeasureUnit.PIECE,
            unitPrice: new Prisma.Decimal('100'),
            totalAmount: new Prisma.Decimal('100'),
            saleDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.sale.createMany({
        data: [
          {
            farmId: farmB.id,
            productType: ProductType.EGGS,
            quantity: new Prisma.Decimal('1'),
            unit: MeasureUnit.CRATE,
            unitPrice: new Prisma.Decimal('10'),
            totalAmount: new Prisma.Decimal('10'),
            saleDate: new Date('2026-03-01'),
            withdrawalOverrideReason: 'Cross override',
            withdrawalOverriddenById: userA.id,
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    await expect(
      prisma.sale.createMany({
        data: [
          {
            farmId: farmB.id,
            productType: ProductType.CROP_PRODUCE,
            quantity: new Prisma.Decimal('-10'),
            unit: MeasureUnit.KG,
            unitPrice: new Prisma.Decimal('20'),
            totalAmount: new Prisma.Decimal('-200'),
            saleDate: new Date('2026-03-01'),
            reversalOfId: saleA.id,
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('enforces unique expense category name per farm', async () => {
    const farmA = await createFarm();
    const farmB = await createFarm();

    await createExpenseCategory(farmA.id, { name: 'Transport' });

    await expect(createExpenseCategory(farmA.id, { name: 'Transport' })).rejects.toThrow();

    const otherFarmCategory = await createExpenseCategory(farmB.id, { name: 'Transport' });
    expect(otherFarmCategory.farmId).toBe(farmB.id);
  });
});
