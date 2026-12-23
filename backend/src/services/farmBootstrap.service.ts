import type { TenantDb } from '../config/tenantDatabase.js';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_VACCINATION_TEMPLATES,
} from '../constants/defaults.js';

export type TenantTransactionClient = Parameters<Parameters<TenantDb['$transaction']>[0]>[0];

export type TenantWriteClient = TenantDb | TenantTransactionClient;

export interface FarmBootstrapResult {
  categoriesCreated: number;
  templatesCreated: number;
  itemsCreated: number;
}

/**
 * Copies the default expense categories and sample vaccination templates into a farm.
 * Idempotent per farm: existing names (case-insensitive) are skipped and never overwritten.
 * Must be called with a tenant-scoped client or tenant-scoped transaction client.
 */
export async function bootstrapFarmDefaults(
  tx: TenantWriteClient,
  farmId: string,
): Promise<FarmBootstrapResult> {
  const result: FarmBootstrapResult = {
    categoriesCreated: 0,
    templatesCreated: 0,
    itemsCreated: 0,
  };

  const existingCategories = await tx.expenseCategory.findMany({
    where: { farmId },
    select: { name: true },
  });
  const existingCategoryNames = new Set(
    existingCategories.map((category) => category.name.toLowerCase()),
  );

  for (const category of DEFAULT_EXPENSE_CATEGORIES) {
    if (existingCategoryNames.has(category.name.toLowerCase())) {
      continue;
    }

    await tx.expenseCategory.create({
      data: {
        farmId,
        name: category.name,
        isSystem: 'isSystem' in category ? category.isSystem : false,
      },
    });
    result.categoriesCreated += 1;
  }

  const existingTemplates = await tx.vaccinationTemplate.findMany({
    where: { farmId },
    select: { name: true },
  });
  const existingTemplateNames = new Set(
    existingTemplates.map((template) => template.name.toLowerCase()),
  );

  for (const template of DEFAULT_VACCINATION_TEMPLATES) {
    if (existingTemplateNames.has(template.name.toLowerCase())) {
      continue;
    }

    const createdTemplate = await tx.vaccinationTemplate.create({
      data: {
        farmId,
        name: template.name,
        livestockType: template.livestockType,
        description: template.description,
        isSample: template.isSample,
      },
    });
    result.templatesCreated += 1;

    for (const [index, item] of template.items.entries()) {
      await tx.vaccinationTemplateItem.create({
        data: {
          farmId,
          templateId: createdTemplate.id,
          vaccineName: item.vaccineName,
          ageInDays: item.ageInDays,
          description: 'description' in item ? item.description : null,
          sortOrder: index + 1,
        },
      });
      result.itemsCreated += 1;
    }
  }

  return result;
}
