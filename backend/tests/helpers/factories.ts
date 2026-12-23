import { randomUUID } from 'node:crypto';
import type {
  Activity,
  Alert,
  Animal,
  AnimalBatch,
  CropCycle,
  Expense,
  ExpenseAllocation,
  ExpenseCategory,
  Farm,
  FarmUnit,
  HealthRecord,
  InventoryItem,
  Sale,
  StockMovement,
  Task,
  User,
  VaccinationTemplate,
  VaccinationTemplateItem,
  WithdrawalRecord,
} from '@prisma/client';
import {
  ActivityType,
  AlertType,
  AnimalSex,
  AnimalStatus,
  BatchStatus,
  CropCycleStatus,
  FarmUnitType,
  HealthRecordStatus,
  HealthRecordType,
  InventoryCategory,
  LivestockType,
  MeasureUnit,
  Prisma,
  ProductType,
  StockMovementType,
  TaskPriority,
  TaskStatus,
  TaskType,
  UserRole,
} from '@prisma/client';
import { tenantDb } from '../../src/config/tenantDatabase.js';
import { bootstrapFarmDefaults } from '../../src/services/farmBootstrap.service.js';
import { getTestPrisma } from './db.js';

export async function createFarm(
  overrides: Partial<Prisma.FarmUncheckedCreateInput> = {},
): Promise<Farm> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.farm.create({
    data: {
      name: `Test Farm ${suffix}`,
      currency: 'GHS',
      timezone: 'Africa/Accra',
      ...overrides,
    },
  });
}

export async function createFarmWithDefaults(
  overrides: Partial<Prisma.FarmUncheckedCreateInput> = {},
): Promise<Farm> {
  const farm = await createFarm(overrides);

  await tenantDb(farm.id).$transaction((tx) => bootstrapFarmDefaults(tx, farm.id));

  return farm;
}

export async function createUser(
  farmId: string,
  overrides: Partial<Omit<Prisma.UserUncheckedCreateInput, 'farmId'>> = {},
): Promise<User> {
  const prisma = getTestPrisma();
  const suffix = randomUUID();

  return prisma.user.create({
    data: {
      farmId,
      email: `user-${suffix}@test.local`,
      passwordHash: 'not-a-real-hash',
      firstName: 'Test',
      lastName: 'User',
      role: UserRole.OWNER,
      ...overrides,
    },
  });
}

export async function createFarmUnit(
  farmId: string,
  overrides: Partial<Omit<Prisma.FarmUnitUncheckedCreateInput, 'farmId'>> = {},
): Promise<FarmUnit> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.farmUnit.create({
    data: {
      farmId,
      type: FarmUnitType.PLOT,
      name: `Unit ${suffix}`,
      ...overrides,
    },
  });
}

export async function createCropCycle(
  farmId: string,
  farmUnitId: string,
  createdById: string,
  overrides: Partial<
    Omit<Prisma.CropCycleUncheckedCreateInput, 'farmId' | 'farmUnitId' | 'createdById'>
  > = {},
): Promise<CropCycle> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.cropCycle.create({
    data: {
      farmId,
      farmUnitId,
      createdById,
      name: `Cycle ${suffix}`,
      cropName: 'Maize',
      status: CropCycleStatus.PLANNED,
      ...overrides,
    },
  });
}

export async function createAnimalBatch(
  farmId: string,
  createdById: string,
  overrides: Partial<Omit<Prisma.AnimalBatchUncheckedCreateInput, 'farmId' | 'createdById'>> = {},
): Promise<AnimalBatch> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.animalBatch.create({
    data: {
      farmId,
      createdById,
      name: `Batch ${suffix}`,
      livestockType: LivestockType.CATTLE,
      initialCount: 10,
      currentCount: 10,
      startDate: new Date('2026-01-01'),
      status: BatchStatus.ACTIVE,
      ...overrides,
    },
  });
}

export async function createAnimal(
  farmId: string,
  animalBatchId: string,
  overrides: Partial<Omit<Prisma.AnimalUncheckedCreateInput, 'farmId' | 'animalBatchId'>> = {},
): Promise<Animal> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.animal.create({
    data: {
      farmId,
      animalBatchId,
      tagNumber: `TAG-${suffix}`,
      sex: AnimalSex.UNKNOWN,
      status: AnimalStatus.ACTIVE,
      ...overrides,
    },
  });
}

export async function createInventoryItem(
  farmId: string,
  overrides: Partial<Omit<Prisma.InventoryItemUncheckedCreateInput, 'farmId'>> = {},
): Promise<InventoryItem> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.inventoryItem.create({
    data: {
      farmId,
      name: `Item ${suffix}`,
      category: InventoryCategory.FEED,
      unit: MeasureUnit.KG,
      currentQuantity: new Prisma.Decimal('0'),
      averageCost: new Prisma.Decimal('0'),
      reorderLevel: new Prisma.Decimal('10'),
      ...overrides,
    },
  });
}

export async function createStockMovement(
  farmId: string,
  inventoryItemId: string,
  performedById: string,
  overrides: Partial<
    Omit<Prisma.StockMovementUncheckedCreateInput, 'farmId' | 'inventoryItemId' | 'performedById'>
  > = {},
  options: { updateItem?: boolean } = {},
): Promise<StockMovement> {
  const prisma = getTestPrisma();

  const movement = await prisma.stockMovement.create({
    data: {
      farmId,
      inventoryItemId,
      performedById,
      type: StockMovementType.STOCK_IN,
      quantityDelta: new Prisma.Decimal('10.000'),
      unitCost: new Prisma.Decimal('5.0000'),
      totalCost: new Prisma.Decimal('50.00'),
      balanceAfter: new Prisma.Decimal('10.000'),
      averageCostAfter: new Prisma.Decimal('5.0000'),
      ...overrides,
    },
  });

  if (options.updateItem) {
    await prisma.inventoryItem.update({
      where: { id: inventoryItemId },
      data: {
        currentQuantity: movement.balanceAfter,
        averageCost: movement.averageCostAfter,
      },
    });
  }

  return movement;
}

export async function createActivity(
  farmId: string,
  performedById: string,
  overrides: Partial<Omit<Prisma.ActivityUncheckedCreateInput, 'farmId' | 'performedById'>> = {},
): Promise<Activity> {
  const prisma = getTestPrisma();

  return prisma.activity.create({
    data: {
      farmId,
      performedById,
      type: ActivityType.OTHER,
      activityDate: new Date('2026-03-01'),
      ...overrides,
    },
  });
}

export async function createVaccinationTemplate(
  farmId: string,
  overrides: Partial<Omit<Prisma.VaccinationTemplateUncheckedCreateInput, 'farmId'>> = {},
  items: Omit<Prisma.VaccinationTemplateItemUncheckedCreateInput, 'farmId' | 'templateId'>[] = [],
): Promise<VaccinationTemplate & { items: VaccinationTemplateItem[] }> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  const template = await prisma.vaccinationTemplate.create({
    data: {
      farmId,
      name: `Template ${suffix}`,
      livestockType: LivestockType.BROILER,
      isSample: true,
      ...overrides,
    },
  });

  const createdItems: VaccinationTemplateItem[] = [];
  for (const item of items) {
    const created = await prisma.vaccinationTemplateItem.create({
      data: {
        farmId,
        templateId: template.id,
        ...item,
      },
    });
    createdItems.push(created);
  }

  return {
    ...template,
    items: createdItems,
  };
}

export async function createHealthRecord(
  farmId: string,
  animalBatchId: string,
  createdById: string,
  overrides: Partial<
    Omit<Prisma.HealthRecordUncheckedCreateInput, 'farmId' | 'animalBatchId' | 'createdById'>
  > = {},
): Promise<HealthRecord> {
  const prisma = getTestPrisma();

  return prisma.healthRecord.create({
    data: {
      farmId,
      animalBatchId,
      createdById,
      type: HealthRecordType.VACCINATION,
      status: HealthRecordStatus.COMPLETED,
      title: 'Standard Vaccine',
      administeredDate: new Date('2026-03-01'),
      ...overrides,
    },
  });
}

export async function createWithdrawalRecord(
  farmId: string,
  animalBatchId: string,
  healthRecordId: string,
  overrides: Partial<
    Omit<Prisma.WithdrawalRecordUncheckedCreateInput, 'farmId' | 'animalBatchId' | 'healthRecordId'>
  > = {},
): Promise<WithdrawalRecord> {
  const prisma = getTestPrisma();

  return prisma.withdrawalRecord.create({
    data: {
      farmId,
      animalBatchId,
      healthRecordId,
      startDate: new Date('2026-03-01'),
      withdrawalDays: 7,
      endDate: new Date('2026-03-08'),
      ...overrides,
    },
  });
}

export async function createExpenseCategory(
  farmId: string,
  overrides: Partial<Omit<Prisma.ExpenseCategoryUncheckedCreateInput, 'farmId'>> = {},
): Promise<ExpenseCategory> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.expenseCategory.create({
    data: {
      farmId,
      name: `Category ${suffix}`,
      ...overrides,
    },
  });
}

export async function createExpense(
  farmId: string,
  categoryId: string,
  createdById: string,
  overrides: Partial<
    Omit<Prisma.ExpenseUncheckedCreateInput, 'farmId' | 'categoryId' | 'createdById'>
  > = {},
  allocations: Omit<Prisma.ExpenseAllocationUncheckedCreateInput, 'farmId' | 'expenseId'>[] = [],
): Promise<Expense & { allocations: ExpenseAllocation[] }> {
  const prisma = getTestPrisma();

  return prisma.$transaction(async (tx) => {
    const expense = await tx.expense.create({
      data: {
        farmId,
        categoryId,
        createdById,
        description: 'Test Expense',
        amount: new Prisma.Decimal('100.00'),
        expenseDate: new Date('2026-03-01'),
        ...overrides,
      },
    });

    const createdAllocations: ExpenseAllocation[] = [];
    for (const allocation of allocations) {
      const created = await tx.expenseAllocation.create({
        data: {
          farmId,
          expenseId: expense.id,
          ...allocation,
        },
      });
      createdAllocations.push(created);
    }

    return {
      ...expense,
      allocations: createdAllocations,
    };
  });
}

export async function createSale(
  farmId: string,
  createdById: string,
  overrides: Partial<Omit<Prisma.SaleUncheckedCreateInput, 'farmId' | 'createdById'>> = {},
): Promise<Sale> {
  const prisma = getTestPrisma();

  return prisma.sale.create({
    data: {
      farmId,
      createdById,
      productType: ProductType.CROP_PRODUCE,
      quantity: new Prisma.Decimal('10.000'),
      unit: MeasureUnit.KG,
      unitPrice: new Prisma.Decimal('20.00'),
      totalAmount: new Prisma.Decimal('200.00'),
      saleDate: new Date('2026-03-01'),
      ...overrides,
    },
  });
}

export async function createTask(
  farmId: string,
  createdById: string,
  overrides: Partial<Omit<Prisma.TaskUncheckedCreateInput, 'farmId' | 'createdById'>> = {},
): Promise<Task> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.task.create({
    data: {
      farmId,
      createdById,
      title: `Task ${suffix}`,
      type: TaskType.GENERAL,
      status: TaskStatus.PENDING,
      priority: TaskPriority.MEDIUM,
      dueDate: new Date('2026-03-01'),
      ...overrides,
    },
  });
}

export async function createAlert(
  farmId: string,
  userId: string,
  overrides: Partial<Omit<Prisma.AlertUncheckedCreateInput, 'farmId' | 'userId'>> = {},
): Promise<Alert> {
  const prisma = getTestPrisma();
  const suffix = randomUUID().slice(0, 8);

  return prisma.alert.create({
    data: {
      farmId,
      userId,
      type: AlertType.LOW_STOCK,
      title: 'Low stock',
      message: 'Item is below its reorder level.',
      dedupeKey: `LOW_STOCK:${suffix}:2026-03-01`,
      ...overrides,
    },
  });
}
