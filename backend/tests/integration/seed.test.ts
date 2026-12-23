import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { DEMO_FARM_NAME, runSeed } from '../../prisma/seed.js';
import { closeTestPrisma, getTestPrisma, resetDatabase } from '../helpers/db.js';

describe('development seed (integration)', () => {
  const prisma = getTestPrisma();

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('creates the demo farm and defaults once and is fully idempotent on re-run', async () => {
    const first = await runSeed();
    expect(first.farmCreated).toBe(true);
    expect(first.categoriesCreated).toBe(8);
    expect(first.templatesCreated).toBe(2);
    expect(first.itemsCreated).toBe(13);

    const farm = await prisma.farm.findUniqueOrThrow({ where: { id: first.farmId } });
    expect(farm.name).toBe(DEMO_FARM_NAME);
    expect(farm.region).toBe('Ashanti');
    expect(farm.currency).toBe('GHS');
    expect(farm.timezone).toBe('Africa/Accra');

    const modelsBefore = await Promise.all([
      prisma.farm.findMany({ orderBy: { id: 'asc' } }),
      prisma.expenseCategory.findMany({ orderBy: { id: 'asc' } }),
      prisma.vaccinationTemplate.findMany({ orderBy: { id: 'asc' } }),
      prisma.vaccinationTemplateItem.findMany({ orderBy: { id: 'asc' } }),
      prisma.user.count(),
      prisma.task.count(),
      prisma.inventoryItem.count(),
      prisma.stockMovement.count(),
    ]);
    expect(modelsBefore[0]).toHaveLength(1);
    expect(modelsBefore[1]).toHaveLength(8);
    expect(modelsBefore[2]).toHaveLength(2);
    expect(modelsBefore[3]).toHaveLength(13);
    expect(modelsBefore.slice(4)).toEqual([0, 0, 0, 0]);

    const second = await runSeed();
    expect(second).toEqual({
      farmCreated: false,
      farmId: first.farmId,
      categoriesCreated: 0,
      templatesCreated: 0,
      itemsCreated: 0,
    });

    const modelsAfter = await Promise.all([
      prisma.farm.findMany({ orderBy: { id: 'asc' } }),
      prisma.expenseCategory.findMany({ orderBy: { id: 'asc' } }),
      prisma.vaccinationTemplate.findMany({ orderBy: { id: 'asc' } }),
      prisma.vaccinationTemplateItem.findMany({ orderBy: { id: 'asc' } }),
    ]);
    expect(modelsAfter).toEqual(modelsBefore.slice(0, 4));
  });

  it('refuses to run when NODE_ENV is production', async () => {
    const previousNodeEnv = process.env['NODE_ENV'];

    process.env['NODE_ENV'] = 'production';
    try {
      await expect(runSeed()).rejects.toThrow(/production/i);
    } finally {
      process.env['NODE_ENV'] = previousNodeEnv;
    }

    expect(await prisma.farm.count()).toBe(0);
  });
});
