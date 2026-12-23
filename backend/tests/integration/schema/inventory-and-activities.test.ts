import {
  ActivityType,
  FarmUnitType,
  InventoryCategory,
  MeasureUnit,
  Prisma,
  StockMovementType,
} from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createActivity,
  createAnimal,
  createAnimalBatch,
  createCropCycle,
  createFarm,
  createFarmUnit,
  createInventoryItem,
  createStockMovement,
  createUser,
} from '../../helpers/factories.js';

describe('inventory and activities schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates an inventory item, STOCK_IN, STOCK_OUT, ADJUSTMENT, REVERSAL, and activities', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);

    const item = await createInventoryItem(farm.id, {
      name: 'NPK 15-15-15',
      category: InventoryCategory.FERTILISER,
      unit: MeasureUnit.BAG,
      reorderLevel: new Prisma.Decimal('5.000'),
    });

    const stockIn = await createStockMovement(
      farm.id,
      item.id,
      user.id,
      {
        type: StockMovementType.STOCK_IN,
        quantityDelta: new Prisma.Decimal('20.000'),
        unitCost: new Prisma.Decimal('300.0000'),
        totalCost: new Prisma.Decimal('6000.00'),
        balanceAfter: new Prisma.Decimal('20.000'),
        averageCostAfter: new Prisma.Decimal('300.0000'),
        supplier: 'Agro Depot Ltd',
      },
      { updateItem: true },
    );

    const stockOut = await createStockMovement(
      farm.id,
      item.id,
      user.id,
      {
        type: StockMovementType.STOCK_OUT,
        quantityDelta: new Prisma.Decimal('-5.000'),
        unitCost: new Prisma.Decimal('300.0000'),
        totalCost: new Prisma.Decimal('1500.00'),
        balanceAfter: new Prisma.Decimal('15.000'),
        averageCostAfter: new Prisma.Decimal('300.0000'),
        cropCycleId: cycle.id,
      },
      { updateItem: true },
    );

    const adjustment = await createStockMovement(farm.id, item.id, user.id, {
      type: StockMovementType.ADJUSTMENT,
      quantityDelta: new Prisma.Decimal('-1.000'),
      unitCost: new Prisma.Decimal('300.0000'),
      totalCost: new Prisma.Decimal('300.00'),
      balanceAfter: new Prisma.Decimal('14.000'),
      averageCostAfter: new Prisma.Decimal('300.0000'),
      reason: 'Damaged bag during storage',
    });

    const reversal = await createStockMovement(farm.id, item.id, user.id, {
      type: StockMovementType.REVERSAL,
      quantityDelta: new Prisma.Decimal('5.000'),
      unitCost: new Prisma.Decimal('300.0000'),
      totalCost: new Prisma.Decimal('1500.00'),
      balanceAfter: new Prisma.Decimal('19.000'),
      averageCostAfter: new Prisma.Decimal('300.0000'),
      cropCycleId: cycle.id,
      reversalOfId: stockOut.id,
      reason: 'Duplicate application entry',
    });

    const activityWithMovement = await createActivity(farm.id, user.id, {
      type: ActivityType.INPUT_APPLICATION,
      cropCycleId: cycle.id,
      inventoryItemId: item.id,
      quantity: new Prisma.Decimal('5.000'),
      unit: MeasureUnit.BAG,
      stockMovementId: stockOut.id,
    });

    const activityWithoutMovement = await createActivity(farm.id, user.id, {
      type: ActivityType.WEEDING,
      cropCycleId: cycle.id,
      notes: 'Manual weeding across north rows',
    });

    expect(stockIn.type).toBe(StockMovementType.STOCK_IN);
    expect(adjustment.type).toBe(StockMovementType.ADJUSTMENT);
    expect(reversal.reversalOfId).toBe(stockOut.id);
    expect(activityWithMovement.stockMovementId).toBe(stockOut.id);
    expect(activityWithoutMovement.stockMovementId).toBeNull();
  });

  it('enforces database CHECK and uniqueness guards on inventory_items and stock_movements', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const cycle = await createCropCycle(farm.id, plot.id, user.id);
    const batch = await createAnimalBatch(farm.id, user.id);
    const item = await createInventoryItem(farm.id, {
      currentQuantity: new Prisma.Decimal('10.000'),
    });

    // currentQuantity cannot go negative
    await expect(
      prisma.inventoryItem.update({
        where: { id: item.id },
        data: { currentQuantity: new Prisma.Decimal('-0.001') },
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // quantityDelta = 0 rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        quantityDelta: new Prisma.Decimal('0'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // negative unitCost rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        unitCost: new Prisma.Decimal('-1.0000'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // STOCK_IN with negative delta rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        type: StockMovementType.STOCK_IN,
        quantityDelta: new Prisma.Decimal('-5.000'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // STOCK_OUT with positive delta rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        type: StockMovementType.STOCK_OUT,
        quantityDelta: new Prisma.Decimal('5.000'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // REVERSAL without reversalOfId rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        type: StockMovementType.REVERSAL,
        quantityDelta: new Prisma.Decimal('5.000'),
        reversalOfId: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    const original = await createStockMovement(farm.id, item.id, user.id, {
      type: StockMovementType.STOCK_OUT,
      quantityDelta: new Prisma.Decimal('-2.000'),
      unitCost: new Prisma.Decimal('5.0000'),
      totalCost: new Prisma.Decimal('10.00'),
      balanceAfter: new Prisma.Decimal('8.000'),
      averageCostAfter: new Prisma.Decimal('5.0000'),
    });

    // non-REVERSAL with reversalOfId rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        type: StockMovementType.STOCK_IN,
        quantityDelta: new Prisma.Decimal('2.000'),
        reversalOfId: original.id,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // movement linked to both a cycle and a batch rejected
    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        cropCycleId: cycle.id,
        animalBatchId: batch.id,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // reversing the same movement twice rejected (unique)
    await createStockMovement(farm.id, item.id, user.id, {
      type: StockMovementType.REVERSAL,
      quantityDelta: new Prisma.Decimal('2.000'),
      reversalOfId: original.id,
    });

    await expect(
      createStockMovement(farm.id, item.id, user.id, {
        type: StockMovementType.REVERSAL,
        quantityDelta: new Prisma.Decimal('2.000'),
        reversalOfId: original.id,
      }),
    ).rejects.toThrow();
  });

  it('prevents UPDATE and DELETE on stock_movements via append-only triggers', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const item = await createInventoryItem(farm.id);
    const movement = await createStockMovement(farm.id, item.id, user.id);

    await expect(
      prisma.$executeRaw`UPDATE stock_movements SET reason = 'tampered' WHERE id = ${movement.id}::uuid`,
    ).rejects.toThrow(/append-only/i);

    await expect(
      prisma.$executeRaw`DELETE FROM stock_movements WHERE id = ${movement.id}::uuid`,
    ).rejects.toThrow(/append-only/i);
  });

  it('enforces case-insensitive partial unique inventory item name per farm', async () => {
    const farmA = await createFarm();
    const farmB = await createFarm();

    const first = await createInventoryItem(farmA.id, { name: 'Starter Mash' });

    await expect(createInventoryItem(farmA.id, { name: 'starter mash' })).rejects.toThrow();

    // Allowed in another farm
    const otherFarmItem = await createInventoryItem(farmB.id, { name: 'starter mash' });
    expect(otherFarmItem.farmId).toBe(farmB.id);

    // Allowed after soft-delete in the same farm
    await prisma.inventoryItem.update({
      where: { id: first.id },
      data: { deletedAt: new Date() },
    });

    const recreated = await createInventoryItem(farmA.id, { name: 'STARTER MASH' });
    expect(recreated.id).not.toBe(first.id);
  });

  it('rejects cross-tenant foreign keys on stock_movements and activities', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const plotA = await createFarmUnit(farmA.id, { type: FarmUnitType.PLOT });
    const cycleA = await createCropCycle(farmA.id, plotA.id, userA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const animalA = await createAnimal(farmA.id, batchA.id);
    const itemA = await createInventoryItem(farmA.id);
    const movementA = await createStockMovement(farmA.id, itemA.id, userA.id);

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);
    const itemB = await createInventoryItem(farmB.id);
    const batchB = await createAnimalBatch(farmB.id, userB.id);

    // Movement pointing at another farm's item
    await expect(
      prisma.stockMovement.createMany({
        data: [
          {
            farmId: farmB.id,
            inventoryItemId: itemA.id,
            type: StockMovementType.STOCK_IN,
            quantityDelta: new Prisma.Decimal('1'),
            unitCost: new Prisma.Decimal('1'),
            totalCost: new Prisma.Decimal('1'),
            balanceAfter: new Prisma.Decimal('1'),
            averageCostAfter: new Prisma.Decimal('1'),
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Movement pointing at another farm's crop cycle
    await expect(
      prisma.stockMovement.createMany({
        data: [
          {
            farmId: farmB.id,
            inventoryItemId: itemB.id,
            cropCycleId: cycleA.id,
            type: StockMovementType.STOCK_OUT,
            quantityDelta: new Prisma.Decimal('-1'),
            unitCost: new Prisma.Decimal('1'),
            totalCost: new Prisma.Decimal('1'),
            balanceAfter: new Prisma.Decimal('1'),
            averageCostAfter: new Prisma.Decimal('1'),
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Movement pointing at another farm's animal batch
    await expect(
      prisma.stockMovement.createMany({
        data: [
          {
            farmId: farmB.id,
            inventoryItemId: itemB.id,
            animalBatchId: batchA.id,
            type: StockMovementType.STOCK_OUT,
            quantityDelta: new Prisma.Decimal('-1'),
            unitCost: new Prisma.Decimal('1'),
            totalCost: new Prisma.Decimal('1'),
            balanceAfter: new Prisma.Decimal('1'),
            averageCostAfter: new Prisma.Decimal('1'),
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Movement pointing at another farm's user
    await expect(
      prisma.stockMovement.createMany({
        data: [
          {
            farmId: farmB.id,
            inventoryItemId: itemB.id,
            type: StockMovementType.STOCK_IN,
            quantityDelta: new Prisma.Decimal('1'),
            unitCost: new Prisma.Decimal('1'),
            totalCost: new Prisma.Decimal('1'),
            balanceAfter: new Prisma.Decimal('1'),
            averageCostAfter: new Prisma.Decimal('1'),
            performedById: userA.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Reversal pointing at another farm's movement
    await expect(
      prisma.stockMovement.createMany({
        data: [
          {
            farmId: farmB.id,
            inventoryItemId: itemB.id,
            type: StockMovementType.REVERSAL,
            reversalOfId: movementA.id,
            quantityDelta: new Prisma.Decimal('-1'),
            unitCost: new Prisma.Decimal('1'),
            totalCost: new Prisma.Decimal('1'),
            balanceAfter: new Prisma.Decimal('1'),
            averageCostAfter: new Prisma.Decimal('1'),
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Activity pointing at another farm's cycle
    await expect(
      prisma.activity.createMany({
        data: [
          {
            farmId: farmB.id,
            type: ActivityType.WEEDING,
            activityDate: new Date('2026-03-01'),
            cropCycleId: cycleA.id,
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Activity pointing at another farm's animal
    await expect(
      prisma.activity.createMany({
        data: [
          {
            farmId: farmB.id,
            type: ActivityType.FEEDING,
            activityDate: new Date('2026-03-01'),
            animalBatchId: batchB.id,
            animalId: animalA.id,
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Activity pointing at another farm's stock movement
    await expect(
      prisma.activity.createMany({
        data: [
          {
            farmId: farmB.id,
            type: ActivityType.INPUT_APPLICATION,
            activityDate: new Date('2026-03-01'),
            stockMovementId: movementA.id,
            performedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('enforces activity animal-batch consistency trigger and unique stockMovementId', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const batchA = await createAnimalBatch(farm.id, user.id, { name: 'Batch A' });
    const batchB = await createAnimalBatch(farm.id, user.id, { name: 'Batch B' });
    const animalB = await createAnimal(farm.id, batchB.id, { tagNumber: 'B-100' });
    const item = await createInventoryItem(farm.id);
    const movement = await createStockMovement(farm.id, item.id, user.id);

    // Animal without batch rejected
    await expect(
      createActivity(farm.id, user.id, {
        type: ActivityType.MORTALITY,
        animalId: animalB.id,
      }),
    ).rejects.toThrow(/animal_batch_id must be set/i);

    // Animal from another batch rejected
    await expect(
      createActivity(farm.id, user.id, {
        type: ActivityType.MORTALITY,
        animalBatchId: batchA.id,
        animalId: animalB.id,
      }),
    ).rejects.toThrow(/does not belong to animal batch/i);

    // One activity per stock movement enforced
    await createActivity(farm.id, user.id, {
      type: ActivityType.FEEDING,
      animalBatchId: batchA.id,
      stockMovementId: movement.id,
    });

    await expect(
      createActivity(farm.id, user.id, {
        type: ActivityType.FEEDING,
        animalBatchId: batchA.id,
        stockMovementId: movement.id,
      }),
    ).rejects.toThrow();
  });
});
