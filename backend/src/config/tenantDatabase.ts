/**
 * Tenant-scoped Prisma client factory.
 *
 * Every query on a tenant model is rewritten so that:
 * - reads and writes with a `where` clause are restricted to the tenant's `farmId`
 *   and, for soft-delete models, hidden rows (`deletedAt: null`) unless
 *   `includeDeleted` is requested;
 * - creates set `farmId` on the top-level row (including every `createMany` item);
 * - append-only and non-hard-deletable operations are blocked;
 * - global models (`Farm`, `AuditLog`) pass through unchanged;
 * - raw SQL entry points throw `TenantViolationError`.
 *
 * Nested writes are intentionally NOT rewritten. Top-level `farmId` injection plus
 * Prisma's propagation of the parent's shared `farmId` and the database's NOT NULL
 * `farm_id` and composite foreign keys guarantee that nested writes cannot create or
 * link rows belonging to another farm: a mismatched nested reference fails at the
 * database.
 */
import {
  APPEND_ONLY_MODELS,
  GLOBAL_MODELS,
  HARD_DELETE_ALLOWED_MODELS,
  SOFT_DELETE_MODELS,
  TENANT_MODELS,
} from '../constants/tenancy.js';
import { TenantViolationError } from '../utils/tenantErrors.js';
import { getPrisma } from './database.js';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const GLOBAL_MODEL_SET = new Set<string>(GLOBAL_MODELS);
const TENANT_MODEL_SET = new Set<string>(TENANT_MODELS);
const SOFT_DELETE_MODEL_SET = new Set<string>(SOFT_DELETE_MODELS);
const APPEND_ONLY_MODEL_SET = new Set<string>(APPEND_ONLY_MODELS);
const HARD_DELETE_ALLOWED_MODEL_SET = new Set<string>(HARD_DELETE_ALLOWED_MODELS);

const READ_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);

const UPDATE_OPERATIONS = new Set(['update', 'updateMany', 'updateManyAndReturn']);

const WHERE_WRITE_OPERATIONS = new Set([
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

const DELETE_OPERATIONS = new Set(['delete', 'deleteMany']);

const APPEND_ONLY_BLOCKED_OPERATIONS = new Set([
  'update',
  'updateMany',
  'updateManyAndReturn',
  'delete',
  'deleteMany',
  'upsert',
]);

const CREATE_OPERATIONS = new Set(['create', 'createMany', 'createManyAndReturn']);

const RAW_SQL_OPERATIONS = [
  '$queryRaw',
  '$queryRawUnsafe',
  '$executeRaw',
  '$executeRawUnsafe',
] as const;

type ArgsRecord = Record<string, unknown>;

interface ScopeContext {
  farmId: string;
  includeDeleted: boolean;
  isSoftDelete: boolean;
}

function isRecord(value: unknown): value is ArgsRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function scopeWhere(
  where: unknown,
  model: string,
  operation: string,
  context: ScopeContext,
): ArgsRecord {
  const existing = isRecord(where) ? where : {};

  if (existing.farmId !== undefined && existing.farmId !== context.farmId) {
    throw new TenantViolationError(
      model,
      operation,
      'where.farmId does not match the tenant scope',
    );
  }

  // Spread keeps AND semantics relative to any existing OR/AND filters.
  const scoped: ArgsRecord = { ...existing, farmId: context.farmId };

  if (context.isSoftDelete && !context.includeDeleted) {
    scoped.deletedAt = null;
  }

  return scoped;
}

function applyTenantFarmIdToRecord(
  data: unknown,
  model: string,
  operation: string,
  farmId: string,
): unknown {
  if (!isRecord(data)) {
    return data;
  }

  const existingFarmId = data.farmId;
  if (existingFarmId !== undefined && existingFarmId !== farmId) {
    throw new TenantViolationError(model, operation, 'data.farmId does not match the tenant scope');
  }

  return { ...data, farmId };
}

function applyTenantFarmIdToData(
  data: unknown,
  model: string,
  operation: string,
  farmId: string,
): unknown {
  if (Array.isArray(data)) {
    return data.map((item) => applyTenantFarmIdToRecord(item, model, operation, farmId));
  }

  return applyTenantFarmIdToRecord(data, model, operation, farmId);
}

function assertDataFarmIdMatches(
  data: unknown,
  model: string,
  operation: string,
  farmId: string,
): unknown {
  if (!isRecord(data)) {
    return data;
  }

  const existingFarmId = data.farmId;
  if (existingFarmId !== undefined && existingFarmId !== farmId) {
    throw new TenantViolationError(model, operation, 'data.farmId does not match the tenant scope');
  }

  return data;
}

function rewriteOperationArgs(
  model: string | undefined,
  operation: string,
  rawArgs: unknown,
  farmId: string,
  includeDeleted: boolean,
): unknown {
  if (!model) {
    return rawArgs;
  }

  if (GLOBAL_MODEL_SET.has(model)) {
    return rawArgs;
  }

  if (!TENANT_MODEL_SET.has(model)) {
    throw new TenantViolationError(
      model,
      operation,
      'model is not classified as tenant-scoped or global',
    );
  }

  if (APPEND_ONLY_MODEL_SET.has(model) && APPEND_ONLY_BLOCKED_OPERATIONS.has(operation)) {
    throw new TenantViolationError(
      model,
      operation,
      'append-only models cannot be updated or deleted; create a reversal row instead',
    );
  }

  if (DELETE_OPERATIONS.has(operation) && !HARD_DELETE_ALLOWED_MODEL_SET.has(model)) {
    throw new TenantViolationError(
      model,
      operation,
      'hard delete is not allowed for this model; soft-delete or create a reversal row instead',
    );
  }

  const args: ArgsRecord = isRecord(rawArgs) ? rawArgs : {};
  const context: ScopeContext = {
    farmId,
    includeDeleted,
    isSoftDelete: SOFT_DELETE_MODEL_SET.has(model),
  };

  if (READ_OPERATIONS.has(operation)) {
    return {
      ...args,
      where: scopeWhere(args.where, model, operation, context),
    };
  }

  if (WHERE_WRITE_OPERATIONS.has(operation)) {
    const where = scopeWhere(args.where, model, operation, context);

    if (operation === 'upsert') {
      return {
        ...args,
        where,
        create: applyTenantFarmIdToData(args.create, model, operation, farmId),
        update: assertDataFarmIdMatches(args.update, model, operation, farmId),
      };
    }

    if (UPDATE_OPERATIONS.has(operation)) {
      return {
        ...args,
        where,
        data: assertDataFarmIdMatches(args.data, model, operation, farmId),
      };
    }

    return { ...args, where };
  }

  if (CREATE_OPERATIONS.has(operation)) {
    return {
      ...args,
      data: applyTenantFarmIdToData(args.data, model, operation, farmId),
    };
  }

  throw new TenantViolationError(
    model,
    operation,
    'operation is not supported on tenant-scoped models',
  );
}

/**
 * Prisma's query extension types `query` against each model and operation's exact
 * argument type, while tenant scoping rewrites arguments structurally. This helper is
 * the single place where the rewritten arguments are cast back to Prisma's generated
 * argument type.
 */
function invokeScopedQuery<TArgs, TResult>(
  query: (args: TArgs) => TResult,
  args: unknown,
): TResult {
  return query(args as TArgs);
}

function blockRawSql(client: object): void {
  for (const operation of RAW_SQL_OPERATIONS) {
    Object.defineProperty(client, operation, {
      configurable: true,
      enumerable: false,
      writable: false,
      value: (): never => {
        throw new TenantViolationError(
          'TenantDb',
          operation,
          'raw SQL is not allowed on tenant-scoped clients',
        );
      },
    });
  }
}

function createScopedClient(farmId: string, includeDeleted: boolean) {
  const client = getPrisma().$extends({
    name: 'tenantScope',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          const scopedArgs = rewriteOperationArgs(model, operation, args, farmId, includeDeleted);
          return invokeScopedQuery(query, scopedArgs);
        },
      },
    },
  });

  blockRawSql(client);

  return client;
}

export type TenantDb = ReturnType<typeof createScopedClient>;

export function tenantDb(farmId: string, options: { includeDeleted?: boolean } = {}): TenantDb {
  if (!UUID_PATTERN.test(farmId)) {
    throw new TenantViolationError('TenantDb', 'tenantDb', 'farmId must be a UUID');
  }

  return createScopedClient(farmId, options.includeDeleted === true);
}
