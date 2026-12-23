import { resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { disconnectDatabase, getPrisma } from '../src/config/database.js';
import { tenantDb } from '../src/config/tenantDatabase.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_VACCINATION_TEMPLATES,
} from '../src/constants/defaults.js';
import { bootstrapFarmDefaults } from '../src/services/farmBootstrap.service.js';

export const DEMO_FARM_NAME = 'Demo Farm (Ghana)';

export interface SeedResult {
  farmCreated: boolean;
  farmId: string;
  categoriesCreated: number;
  templatesCreated: number;
  itemsCreated: number;
}

const TOTAL_DEFAULT_CATEGORIES = DEFAULT_EXPENSE_CATEGORIES.length;
const TOTAL_DEFAULT_TEMPLATES = DEFAULT_VACCINATION_TEMPLATES.length;
const TOTAL_DEFAULT_ITEMS = DEFAULT_VACCINATION_TEMPLATES.reduce(
  (total, template) => total + template.items.length,
  0,
);

/**
 * Idempotent development seed: creates the empty demo farm reference data only.
 * No users, tasks, stock, or operational data are created here.
 */
export async function runSeed(): Promise<SeedResult> {
  if (process.env['NODE_ENV'] === 'production') {
    throw new Error('Refusing to run the development seed when NODE_ENV is "production".');
  }

  const prisma = getPrisma();
  let farm = await prisma.farm.findFirst({
    where: { name: DEMO_FARM_NAME },
  });
  const farmCreated = farm === null;

  if (farm === null) {
    farm = await prisma.farm.create({
      data: {
        name: DEMO_FARM_NAME,
        region: 'Ashanti',
        currency: 'GHS',
        timezone: 'Africa/Accra',
      },
    });
    console.log(`[seed] Created farm "${farm.name}" (${farm.id}).`);
  } else {
    console.log(`[seed] Farm "${farm.name}" already exists (${farm.id}); skipped.`);
  }

  const bootstrap = await tenantDb(farm.id).$transaction((tx) =>
    bootstrapFarmDefaults(tx, farm.id),
  );

  const categoriesSkipped = TOTAL_DEFAULT_CATEGORIES - bootstrap.categoriesCreated;
  const templatesSkipped = TOTAL_DEFAULT_TEMPLATES - bootstrap.templatesCreated;
  const itemsSkipped = TOTAL_DEFAULT_ITEMS - bootstrap.itemsCreated;

  console.log(
    `[seed] Expense categories: ${bootstrap.categoriesCreated} created, ${categoriesSkipped} skipped.`,
  );
  console.log(
    `[seed] Vaccination templates: ${bootstrap.templatesCreated} created, ${templatesSkipped} skipped.`,
  );
  console.log(
    `[seed] Vaccination template items: ${bootstrap.itemsCreated} created, ${itemsSkipped} skipped.`,
  );

  const createdCount =
    bootstrap.categoriesCreated +
    bootstrap.templatesCreated +
    bootstrap.itemsCreated +
    (farmCreated ? 1 : 0);

  if (createdCount === 0) {
    console.log('[seed] Done: everything already existed, all items were skipped.');
  } else {
    console.log(`[seed] Done: created ${createdCount} record(s).`);
  }

  return {
    farmCreated,
    farmId: farm.id,
    categoriesCreated: bootstrap.categoriesCreated,
    templatesCreated: bootstrap.templatesCreated,
    itemsCreated: bootstrap.itemsCreated,
  };
}

async function main(): Promise<void> {
  try {
    await runSeed();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[seed] Failed: ${message}`);
    process.exitCode = 1;
  } finally {
    await disconnectDatabase().catch(() => undefined);
  }
}

const entrypoint = process.argv[1];
const isDirectRun =
  entrypoint !== undefined && import.meta.url === pathToFileURL(resolve(entrypoint)).href;

if (isDirectRun) {
  void main();
}
