import {
  AnimalSex,
  AnimalStatus,
  BatchStatus,
  CropCycleStatus,
  FarmUnitType,
  LivestockType,
  MeasureUnit,
  Prisma,
  ProductType,
} from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createAnimal,
  createAnimalBatch,
  createCropCycle,
  createFarm,
  createFarmUnit,
  createUser,
} from '../../helpers/factories.js';

describe('production entities schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates a plot, crop cycle, pen, animal batch, animal, and production record', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);

    const plot = await createFarmUnit(farm.id, {
      type: FarmUnitType.PLOT,
      name: 'North Maize Plot',
    });

    const cycle = await createCropCycle(farm.id, plot.id, user.id, {
      name: '2026 Major Season Maize',
      cropName: 'Maize',
      variety: 'Obaatanpa',
      status: CropCycleStatus.GROWING,
      plantingDate: new Date('2026-03-01'),
      expectedHarvestDate: new Date('2026-06-15'),
      areaPlanted: new Prisma.Decimal('4.50'),
    });

    const pen = await createFarmUnit(farm.id, {
      type: FarmUnitType.PEN,
      name: 'Cattle Pen 1',
      capacity: 30,
    });

    const batch = await createAnimalBatch(farm.id, user.id, {
      farmUnitId: pen.id,
      name: 'Dairy Herd A',
      livestockType: LivestockType.CATTLE,
      breed: 'Friesian',
      initialCount: 12,
      currentCount: 12,
      startDate: new Date('2026-01-10'),
      trackIndividuals: true,
      status: BatchStatus.ACTIVE,
    });

    const animal = await createAnimal(farm.id, batch.id, {
      tagNumber: 'COW-001',
      name: 'Bella',
      sex: AnimalSex.FEMALE,
      status: AnimalStatus.ACTIVE,
    });

    const production = await prisma.production.create({
      data: {
        farmId: farm.id,
        animalBatchId: batch.id,
        animalId: animal.id,
        productType: ProductType.MILK,
        quantity: new Prisma.Decimal('18.500'),
        unit: MeasureUnit.LITRE,
        productionDate: new Date('2026-03-10'),
        recordedById: user.id,
      },
    });

    expect(cycle.farmUnitId).toBe(plot.id);
    expect(batch.farmUnitId).toBe(pen.id);
    expect(batch.trackIndividuals).toBe(true);
    expect(animal.animalBatchId).toBe(batch.id);
    expect(production.quantity.toString()).toBe('18.5');
    expect(production.animalId).toBe(animal.id);
  });

  it('enforces CHECK constraints on crop_cycles, animal_batches, and production', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    const batch = await createAnimalBatch(farm.id, user.id);

    // Harvest date before planting date
    await expect(
      createCropCycle(farm.id, plot.id, user.id, {
        plantingDate: new Date('2026-06-01'),
        expectedHarvestDate: new Date('2026-05-01'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // areaPlanted <= 0
    await expect(
      createCropCycle(farm.id, plot.id, user.id, {
        areaPlanted: new Prisma.Decimal('0'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // initialCount = 0
    await expect(
      createAnimalBatch(farm.id, user.id, {
        initialCount: 0,
        currentCount: 0,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // negative currentCount
    await expect(
      createAnimalBatch(farm.id, user.id, {
        initialCount: 10,
        currentCount: -1,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // production quantity = 0
    await expect(
      prisma.production.create({
        data: {
          farmId: farm.id,
          animalBatchId: batch.id,
          productType: ProductType.MILK,
          quantity: new Prisma.Decimal('0'),
          unit: MeasureUnit.LITRE,
          productionDate: new Date('2026-03-10'),
          recordedById: user.id,
        },
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // trackIndividuals true for BROILER and LAYER rejected
    await expect(
      createAnimalBatch(farm.id, user.id, {
        livestockType: LivestockType.BROILER,
        trackIndividuals: true,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    await expect(
      createAnimalBatch(farm.id, user.id, {
        livestockType: LivestockType.LAYER,
        trackIndividuals: true,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // trackIndividuals true for CATTLE allowed
    const cattleBatch = await createAnimalBatch(farm.id, user.id, {
      livestockType: LivestockType.CATTLE,
      trackIndividuals: true,
    });
    expect(cattleBatch.trackIndividuals).toBe(true);
  });

  it('enforces case-insensitive partial unique animal tag per farm', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);
    const batchB = await createAnimalBatch(farmB.id, userB.id);

    const first = await createAnimal(farmA.id, batchA.id, { tagNumber: 'GT-101' });

    await expect(createAnimal(farmA.id, batchA.id, { tagNumber: 'gt-101' })).rejects.toThrow();

    // Allowed in another farm
    const otherFarmAnimal = await createAnimal(farmB.id, batchB.id, { tagNumber: 'gt-101' });
    expect(otherFarmAnimal.farmId).toBe(farmB.id);

    // Allowed after soft-delete in the same farm
    await prisma.animal.update({
      where: { id: first.id },
      data: { deletedAt: new Date() },
    });

    const recreated = await createAnimal(farmA.id, batchA.id, { tagNumber: 'GT-101' });
    expect(recreated.id).not.toBe(first.id);
  });

  it('rejects cross-tenant foreign keys across crop cycles, animal batches, animals, and production', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const plotA = await createFarmUnit(farmA.id, { type: FarmUnitType.PLOT });
    const penA = await createFarmUnit(farmA.id, { type: FarmUnitType.PEN });
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const animalA = await createAnimal(farmA.id, batchA.id);

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);
    const batchB = await createAnimalBatch(farmB.id, userB.id);

    // Cycle in farmB pointing at plotA in farmA
    await expect(
      prisma.cropCycle.createMany({
        data: [
          {
            farmId: farmB.id,
            farmUnitId: plotA.id,
            name: 'Cross-tenant Cycle',
            cropName: 'Rice',
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Batch in farmB pointing at penA in farmA
    await expect(
      prisma.animalBatch.createMany({
        data: [
          {
            farmId: farmB.id,
            farmUnitId: penA.id,
            name: 'Cross-tenant Batch',
            livestockType: LivestockType.GOAT,
            initialCount: 5,
            currentCount: 5,
            startDate: new Date('2026-01-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Animal in farmB pointing at batchA in farmA
    await expect(
      prisma.animal.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchA.id,
            tagNumber: 'CROSS-01',
          },
        ],
      }),
    ).rejects.toThrow();

    // Production in farmB pointing at animalA in farmA
    await expect(
      prisma.production.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchB.id,
            animalId: animalA.id,
            productType: ProductType.MILK,
            quantity: new Prisma.Decimal('5.000'),
            unit: MeasureUnit.LITRE,
            productionDate: new Date('2026-03-10'),
            recordedById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('rejects attaching an animal from batch B to a production row of batch A via trigger', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const batchA = await createAnimalBatch(farm.id, user.id, { name: 'Batch A' });
    const batchB = await createAnimalBatch(farm.id, user.id, { name: 'Batch B' });
    const animalInB = await createAnimal(farm.id, batchB.id, { tagNumber: 'B-001' });

    await expect(
      prisma.production.create({
        data: {
          farmId: farm.id,
          animalBatchId: batchA.id,
          animalId: animalInB.id,
          productType: ProductType.MILK,
          quantity: new Prisma.Decimal('3.000'),
          unit: MeasureUnit.LITRE,
          productionDate: new Date('2026-03-10'),
          recordedById: user.id,
        },
      }),
    ).rejects.toThrow(/does not belong to animal batch/i);

    // Also verify UPDATE is rejected
    const valid = await prisma.production.create({
      data: {
        farmId: farm.id,
        animalBatchId: batchA.id,
        productType: ProductType.MILK,
        quantity: new Prisma.Decimal('4.000'),
        unit: MeasureUnit.LITRE,
        productionDate: new Date('2026-03-10'),
        recordedById: user.id,
      },
    });

    await expect(
      prisma.production.update({
        where: { id: valid.id },
        data: { animalId: animalInB.id },
      }),
    ).rejects.toThrow(/does not belong to animal batch/i);
  });

  it('restricts deleting a plot that has a crop cycle', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const plot = await createFarmUnit(farm.id, { type: FarmUnitType.PLOT });
    await createCropCycle(farm.id, plot.id, user.id);

    await expect(
      prisma.farmUnit.delete({
        where: { id: plot.id },
      }),
    ).rejects.toThrow();
  });
});
