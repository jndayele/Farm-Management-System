import {
  HealthRecordStatus,
  HealthRecordType,
  InventoryCategory,
  LivestockType,
  MeasureUnit,
  Prisma,
  StockMovementType,
} from '@prisma/client';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createAnimal,
  createAnimalBatch,
  createFarm,
  createHealthRecord,
  createInventoryItem,
  createStockMovement,
  createUser,
  createVaccinationTemplate,
  createWithdrawalRecord,
} from '../../helpers/factories.js';

describe('health and withdrawal schema (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates a vaccination template with items, a scheduled vaccination, and a completed treatment with withdrawal', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const batch = await createAnimalBatch(farm.id, user.id, {
      livestockType: LivestockType.BROILER,
      startDate: new Date('2026-03-01'),
    });

    const template = await createVaccinationTemplate(
      farm.id,
      {
        name: 'Broiler Standard Schedule',
        livestockType: LivestockType.BROILER,
      },
      [
        { vaccineName: 'Newcastle', ageInDays: 7, sortOrder: 1 },
        { vaccineName: 'Gumboro', ageInDays: 14, sortOrder: 2 },
      ],
    );

    const firstItem = template.items[0];
    expect(firstItem).toBeDefined();

    const scheduled = await createHealthRecord(farm.id, batch.id, user.id, {
      type: HealthRecordType.VACCINATION,
      status: HealthRecordStatus.SCHEDULED,
      title: 'Newcastle',
      scheduledDate: new Date('2026-03-08'),
      administeredDate: null,
      templateItemId: firstItem?.id,
    });

    const drug = await createInventoryItem(farm.id, {
      name: 'Oxytetracycline',
      category: InventoryCategory.DRUG,
      unit: MeasureUnit.LITRE,
      withdrawalDays: 14,
    });

    const movement = await createStockMovement(farm.id, drug.id, user.id, {
      type: StockMovementType.STOCK_OUT,
      quantityDelta: new Prisma.Decimal('-0.500'),
      unitCost: new Prisma.Decimal('40.0000'),
      totalCost: new Prisma.Decimal('20.00'),
      balanceAfter: new Prisma.Decimal('4.500'),
      averageCostAfter: new Prisma.Decimal('40.0000'),
      animalBatchId: batch.id,
    });

    const treatment = await createHealthRecord(farm.id, batch.id, user.id, {
      type: HealthRecordType.TREATMENT,
      status: HealthRecordStatus.COMPLETED,
      title: 'Oxytetracycline Treatment',
      administeredDate: new Date('2026-03-10'),
      inventoryItemId: drug.id,
      stockMovementId: movement.id,
      administeredById: user.id,
      dosage: '10ml per 100 birds',
    });

    const withdrawal = await createWithdrawalRecord(farm.id, batch.id, treatment.id, {
      inventoryItemId: drug.id,
      startDate: new Date('2026-03-10'),
      withdrawalDays: 14,
      endDate: new Date('2026-03-24'),
    });

    expect(template.isSample).toBe(true);
    expect(template.items).toHaveLength(2);
    expect(scheduled.templateItemId).toBe(firstItem?.id);
    expect(treatment.stockMovementId).toBe(movement.id);
    expect(withdrawal.healthRecordId).toBe(treatment.id);
    expect(withdrawal.voidedAt).toBeNull();
  });

  it('enforces CHECK constraints on template items, health records, and withdrawal records', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const batch = await createAnimalBatch(farm.id, user.id);
    const template = await createVaccinationTemplate(farm.id);
    const treatment = await createHealthRecord(farm.id, batch.id, user.id, {
      type: HealthRecordType.TREATMENT,
    });

    // Negative ageInDays
    await expect(
      prisma.vaccinationTemplateItem.create({
        data: {
          farmId: farm.id,
          templateId: template.id,
          vaccineName: 'Invalid Vaccine',
          ageInDays: -1,
        },
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // COMPLETED without administeredDate
    await expect(
      createHealthRecord(farm.id, batch.id, user.id, {
        status: HealthRecordStatus.COMPLETED,
        administeredDate: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // SCHEDULED without scheduledDate
    await expect(
      createHealthRecord(farm.id, batch.id, user.id, {
        status: HealthRecordStatus.SCHEDULED,
        scheduledDate: null,
        administeredDate: null,
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Withdrawal endDate before startDate
    await expect(
      createWithdrawalRecord(farm.id, batch.id, treatment.id, {
        startDate: new Date('2026-03-10'),
        withdrawalDays: 5,
        endDate: new Date('2026-03-09'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);

    // Negative withdrawalDays
    await expect(
      createWithdrawalRecord(farm.id, batch.id, treatment.id, {
        startDate: new Date('2026-03-10'),
        withdrawalDays: -2,
        endDate: new Date('2026-03-12'),
      }),
    ).rejects.toThrow(/check constraint|violates/i);
  });

  it('enforces uniqueness on template items, template names, withdrawal records, and stock movement links', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const farmB = await createFarm();

    const template = await createVaccinationTemplate(farmA.id, { name: 'Layer Schedule' });

    // Duplicate item (same age and case-insensitive name) inside one template
    await prisma.vaccinationTemplateItem.create({
      data: {
        farmId: farmA.id,
        templateId: template.id,
        vaccineName: 'Newcastle',
        ageInDays: 7,
      },
    });
    await expect(
      prisma.vaccinationTemplateItem.create({
        data: {
          farmId: farmA.id,
          templateId: template.id,
          vaccineName: 'newcastle',
          ageInDays: 7,
        },
      }),
    ).rejects.toThrow();

    // Duplicate template name in same farm (case-insensitive)
    await expect(createVaccinationTemplate(farmA.id, { name: 'layer schedule' })).rejects.toThrow();

    // Allowed in another farm
    const otherTemplate = await createVaccinationTemplate(farmB.id, { name: 'layer schedule' });
    expect(otherTemplate.farmId).toBe(farmB.id);

    // Allowed after soft-delete in the same farm
    await prisma.vaccinationTemplate.update({
      where: { id: template.id },
      data: { deletedAt: new Date() },
    });
    const recreated = await createVaccinationTemplate(farmA.id, { name: 'LAYER SCHEDULE' });
    expect(recreated.id).not.toBe(template.id);

    // Second withdrawal record for the same health record rejected
    const item = await createInventoryItem(farmA.id);
    const movement = await createStockMovement(farmA.id, item.id, userA.id);
    const treatment = await createHealthRecord(farmA.id, batchA.id, userA.id, {
      type: HealthRecordType.TREATMENT,
      stockMovementId: movement.id,
    });
    await createWithdrawalRecord(farmA.id, batchA.id, treatment.id);
    await expect(createWithdrawalRecord(farmA.id, batchA.id, treatment.id)).rejects.toThrow();

    // Second health record using the same stock movement rejected
    await expect(
      createHealthRecord(farmA.id, batchA.id, userA.id, {
        type: HealthRecordType.TREATMENT,
        stockMovementId: movement.id,
      }),
    ).rejects.toThrow();
  });

  it('rejects cross-tenant foreign keys across templates, health records, and withdrawals', async () => {
    const farmA = await createFarm();
    const userA = await createUser(farmA.id);
    const batchA = await createAnimalBatch(farmA.id, userA.id);
    const animalA = await createAnimal(farmA.id, batchA.id);
    const itemA = await createInventoryItem(farmA.id);
    const templateA = await createVaccinationTemplate(farmA.id, {}, [
      { vaccineName: 'Marek', ageInDays: 1 },
    ]);
    const templateItemA = templateA.items[0];
    const healthA = await createHealthRecord(farmA.id, batchA.id, userA.id);

    const farmB = await createFarm();
    const userB = await createUser(farmB.id);
    const batchB = await createAnimalBatch(farmB.id, userB.id);

    // Template item pointing at another farm's template
    await expect(
      prisma.vaccinationTemplateItem.createMany({
        data: [
          {
            farmId: farmB.id,
            templateId: templateA.id,
            vaccineName: 'Cross Vaccine',
            ageInDays: 5,
          },
        ],
      }),
    ).rejects.toThrow();

    // Health record pointing at another farm's batch
    await expect(
      prisma.healthRecord.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchA.id,
            type: HealthRecordType.CHECKUP,
            status: HealthRecordStatus.COMPLETED,
            title: 'Cross Batch',
            administeredDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Health record pointing at another farm's animal
    await expect(
      prisma.healthRecord.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchB.id,
            animalId: animalA.id,
            type: HealthRecordType.CHECKUP,
            status: HealthRecordStatus.COMPLETED,
            title: 'Cross Animal',
            administeredDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Health record pointing at another farm's inventory item
    await expect(
      prisma.healthRecord.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchB.id,
            inventoryItemId: itemA.id,
            type: HealthRecordType.TREATMENT,
            status: HealthRecordStatus.COMPLETED,
            title: 'Cross Item',
            administeredDate: new Date('2026-03-01'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Health record pointing at another farm's template item
    await expect(
      prisma.healthRecord.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchB.id,
            templateItemId: templateItemA?.id,
            type: HealthRecordType.VACCINATION,
            status: HealthRecordStatus.SCHEDULED,
            title: 'Cross Template Item',
            scheduledDate: new Date('2026-03-08'),
            createdById: userB.id,
          },
        ],
      }),
    ).rejects.toThrow();

    // Withdrawal record pointing at another farm's health record
    await expect(
      prisma.withdrawalRecord.createMany({
        data: [
          {
            farmId: farmB.id,
            animalBatchId: batchB.id,
            healthRecordId: healthA.id,
            startDate: new Date('2026-03-01'),
            withdrawalDays: 7,
            endDate: new Date('2026-03-08'),
          },
        ],
      }),
    ).rejects.toThrow();
  });

  it('rejects a health record whose animal belongs to a different batch via trigger', async () => {
    const farm = await createFarm();
    const user = await createUser(farm.id);
    const batchA = await createAnimalBatch(farm.id, user.id, { name: 'Batch A' });
    const batchB = await createAnimalBatch(farm.id, user.id, { name: 'Batch B' });
    const animalB = await createAnimal(farm.id, batchB.id, { tagNumber: 'B-200' });

    await expect(
      createHealthRecord(farm.id, batchA.id, user.id, {
        animalId: animalB.id,
      }),
    ).rejects.toThrow(/does not belong to animal batch/i);
  });
});
