import { Prisma } from '@prisma/client';

/** Models that are not scoped to a single farm. */
export const GLOBAL_MODELS = ['Farm', 'AuditLog'] as const;

/** Models that hide rows with `deletedAt` by default. */
export const SOFT_DELETE_MODELS = [
  'FarmUnit',
  'CropCycle',
  'AnimalBatch',
  'Animal',
  'InventoryItem',
  'Activity',
  'VaccinationTemplate',
  'HealthRecord',
  'Task',
] as const;

/** Append-only ledgers: rows are never updated or deleted. */
export const APPEND_ONLY_MODELS = [
  'StockMovement',
  'Expense',
  'ExpenseAllocation',
  'Sale',
] as const;

/** Models that may be physically deleted; every other model must be soft-deleted or reversed. */
export const HARD_DELETE_ALLOWED_MODELS = [
  'RefreshToken',
  'PasswordResetToken',
  'Invitation',
  'Alert',
  'VaccinationTemplateItem',
] as const;

const globalModelSet = new Set<string>(GLOBAL_MODELS);

/** Tenant models derived from Prisma's runtime DMMF metadata (every non-global model with farmId). */
export const TENANT_MODELS: readonly string[] = Prisma.dmmf.datamodel.models
  .filter(
    (model) =>
      !globalModelSet.has(model.name) && model.fields.some((field) => field.name === 'farmId'),
  )
  .map((model) => model.name);
