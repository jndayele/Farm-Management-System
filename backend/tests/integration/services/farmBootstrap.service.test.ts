import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { tenantDb } from '../../../src/config/tenantDatabase.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_VACCINATION_TEMPLATES,
} from '../../../src/constants/defaults.js';
import { bootstrapFarmDefaults } from '../../../src/services/farmBootstrap.service.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../../helpers/db.js';
import {
  createExpenseCategory,
  createFarm,
  createFarmWithDefaults,
  createVaccinationTemplate,
} from '../../helpers/factories.js';

const EXPECTED_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES.length;
const EXPECTED_TEMPLATES = DEFAULT_VACCINATION_TEMPLATES.length;
const EXPECTED_ITEMS = DEFAULT_VACCINATION_TEMPLATES.reduce(
  (total, template) => total + template.items.length,
  0,
);

describe('farm bootstrap service (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates the default categories, templates and items for a fresh farm', async () => {
    const farm = await createFarm();

    const result = await tenantDb(farm.id).$transaction((tx) => bootstrapFarmDefaults(tx, farm.id));

    expect(result).toEqual({
      categoriesCreated: EXPECTED_CATEGORIES,
      templatesCreated: EXPECTED_TEMPLATES,
      itemsCreated: EXPECTED_ITEMS,
    });
    expect(await prisma.expenseCategory.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_CATEGORIES,
    );
    expect(await prisma.vaccinationTemplate.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_TEMPLATES,
    );
    expect(await prisma.vaccinationTemplateItem.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_ITEMS,
    );
  });

  it('assigns every created row to the farm and marks Labour as system', async () => {
    const farm = await createFarm();

    await bootstrapFarmDefaults(tenantDb(farm.id), farm.id);

    const categories = await prisma.expenseCategory.findMany({ where: { farmId: farm.id } });
    const templates = await prisma.vaccinationTemplate.findMany({
      where: { farmId: farm.id },
      include: { items: true },
    });

    expect(categories).toHaveLength(EXPECTED_CATEGORIES);
    expect(categories.every((category) => category.farmId === farm.id)).toBe(true);
    expect(
      categories.filter((category) => category.isSystem).map((category) => category.name),
    ).toEqual(['Labour']);

    expect(templates).toHaveLength(EXPECTED_TEMPLATES);
    for (const template of templates) {
      expect(template.farmId).toBe(farm.id);
      expect(template.isSample).toBe(true);
      expect(template.description?.toLowerCase()).toContain('sample');
      expect(template.items).toHaveLength(template.livestockType === 'BROILER' ? 5 : 8);
      expect(template.items.every((item) => item.farmId === farm.id)).toBe(true);
    }
  });

  it('is idempotent and creates nothing when run twice', async () => {
    const farm = await createFarm();
    const db = tenantDb(farm.id);

    const first = await db.$transaction((tx) => bootstrapFarmDefaults(tx, farm.id));
    const second = await db.$transaction((tx) => bootstrapFarmDefaults(tx, farm.id));

    expect(first).toEqual({
      categoriesCreated: EXPECTED_CATEGORIES,
      templatesCreated: EXPECTED_TEMPLATES,
      itemsCreated: EXPECTED_ITEMS,
    });
    expect(second).toEqual({ categoriesCreated: 0, templatesCreated: 0, itemsCreated: 0 });
    expect(await prisma.expenseCategory.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_CATEGORIES,
    );
    expect(await prisma.vaccinationTemplate.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_TEMPLATES,
    );
    expect(await prisma.vaccinationTemplateItem.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_ITEMS,
    );
  });

  it('gives separate copies to two farms without sharing rows', async () => {
    const farmA = await createFarm();
    const farmB = await createFarm();

    await bootstrapFarmDefaults(tenantDb(farmA.id), farmA.id);
    const resultB = await bootstrapFarmDefaults(tenantDb(farmB.id), farmB.id);
    expect(resultB).toEqual({
      categoriesCreated: EXPECTED_CATEGORIES,
      templatesCreated: EXPECTED_TEMPLATES,
      itemsCreated: EXPECTED_ITEMS,
    });

    const categories = await prisma.expenseCategory.findMany({
      where: { farmId: { in: [farmA.id, farmB.id] } },
    });
    const templates = await prisma.vaccinationTemplate.findMany({
      where: { farmId: { in: [farmA.id, farmB.id] } },
    });
    const items = await prisma.vaccinationTemplateItem.findMany({
      where: { farmId: { in: [farmA.id, farmB.id] } },
    });

    const categoryIds = new Set(categories.map((category) => category.id));
    const templateIds = new Set(templates.map((template) => template.id));
    const itemIds = new Set(items.map((item) => item.id));

    expect(categoryIds.size).toBe(EXPECTED_CATEGORIES * 2);
    expect(templateIds.size).toBe(EXPECTED_TEMPLATES * 2);
    expect(itemIds.size).toBe(EXPECTED_ITEMS * 2);
    expect(categories.filter((category) => category.farmId === farmA.id)).toHaveLength(
      EXPECTED_CATEGORIES,
    );
    expect(categories.filter((category) => category.farmId === farmB.id)).toHaveLength(
      EXPECTED_CATEGORIES,
    );
  });

  it('skips partially existing categories case-insensitively and never overwrites them', async () => {
    const farm = await createFarm();
    const existing = await createExpenseCategory(farm.id, { name: 'lAbOuR', isSystem: false });

    const result = await bootstrapFarmDefaults(tenantDb(farm.id), farm.id);

    expect(result).toEqual({
      categoriesCreated: EXPECTED_CATEGORIES - 1,
      templatesCreated: EXPECTED_TEMPLATES,
      itemsCreated: EXPECTED_ITEMS,
    });

    const categories = await prisma.expenseCategory.findMany({ where: { farmId: farm.id } });
    expect(categories).toHaveLength(EXPECTED_CATEGORIES);
    const labour = categories.filter((category) => category.name.toLowerCase() === 'labour');
    expect(labour).toHaveLength(1);
    expect(labour[0]?.id).toBe(existing.id);
    expect(labour[0]?.name).toBe('lAbOuR');
    expect(labour[0]?.isSystem).toBe(false);
  });

  it('skips an existing template case-insensitively without duplicating its items', async () => {
    const farm = await createFarm();
    const existing = await createVaccinationTemplate(farm.id, {
      name: 'bRoIlEr SaMpLe ScHeDuLe',
    });

    const result = await bootstrapFarmDefaults(tenantDb(farm.id), farm.id);

    expect(result).toEqual({
      categoriesCreated: EXPECTED_CATEGORIES,
      templatesCreated: 1,
      itemsCreated: 8,
    });

    const templates = await prisma.vaccinationTemplate.findMany({ where: { farmId: farm.id } });
    expect(templates).toHaveLength(EXPECTED_TEMPLATES);
    const broiler = templates.filter(
      (template) => template.name.toLowerCase() === 'broiler sample schedule',
    );
    expect(broiler).toHaveLength(1);
    expect(broiler[0]?.id).toBe(existing.id);
    expect(await prisma.vaccinationTemplateItem.count({ where: { farmId: farm.id } })).toBe(8);
  });

  it('rolls back the whole operation when a step fails midway', async () => {
    const farm = await createFarm();
    const db = tenantDb(farm.id);

    await expect(
      db.$transaction(async (tx) => {
        let templateCreates = 0;
        const failingTx = new Proxy(tx, {
          get(target, property, receiver): unknown {
            const value: unknown = Reflect.get(target, property, receiver);
            if (property === 'vaccinationTemplate' && typeof value === 'object' && value !== null) {
              return new Proxy(value, {
                get(modelTarget, modelProperty, modelReceiver): unknown {
                  const modelValue: unknown = Reflect.get(
                    modelTarget,
                    modelProperty,
                    modelReceiver,
                  );
                  if (modelProperty !== 'create' || typeof modelValue !== 'function') {
                    return modelValue;
                  }
                  return async (...args: unknown[]): Promise<unknown> => {
                    templateCreates += 1;
                    if (templateCreates === 2) {
                      throw new Error('Injected bootstrap failure');
                    }
                    const create = modelValue as (...createArgs: unknown[]) => Promise<unknown>;
                    return create(...args);
                  };
                },
              });
            }
            return value;
          },
        });

        await bootstrapFarmDefaults(failingTx, farm.id);
      }),
    ).rejects.toThrow('Injected bootstrap failure');

    expect(await prisma.expenseCategory.count({ where: { farmId: farm.id } })).toBe(0);
    expect(await prisma.vaccinationTemplate.count({ where: { farmId: farm.id } })).toBe(0);
    expect(await prisma.vaccinationTemplateItem.count({ where: { farmId: farm.id } })).toBe(0);
  });

  it('provides a createFarmWithDefaults factory helper', async () => {
    const farm = await createFarmWithDefaults({ name: 'Factory Defaults Farm' });

    expect(farm.name).toBe('Factory Defaults Farm');
    expect(await prisma.expenseCategory.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_CATEGORIES,
    );
    expect(await prisma.vaccinationTemplate.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_TEMPLATES,
    );
    expect(await prisma.vaccinationTemplateItem.count({ where: { farmId: farm.id } })).toBe(
      EXPECTED_ITEMS,
    );
  });
});
