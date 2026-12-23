import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface QueryHookParams {
  model?: string;
  operation: string;
  args: unknown;
  query: (args: unknown) => Promise<unknown>;
}

type QueryHook = (params: QueryHookParams) => Promise<unknown>;

interface CapturedExtension {
  name?: string;
  query: {
    $allModels: {
      $allOperations: QueryHook;
    };
  };
}

interface RawSqlClient {
  $queryRaw: (...args: unknown[]) => Promise<unknown>;
  $queryRawUnsafe: (...args: unknown[]) => Promise<unknown>;
  $executeRaw: (...args: unknown[]) => Promise<unknown>;
  $executeRawUnsafe: (...args: unknown[]) => Promise<unknown>;
}

const { getPrismaMock, baseClientMock, capturedExtensions, createRawClientMock } = vi.hoisted(
  () => {
    const captured: unknown[] = [];

    const createRaw = () => ({
      $queryRaw: vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]),
      $queryRawUnsafe: vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue([]),
      $executeRaw: vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(0),
      $executeRawUnsafe: vi.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(0),
    });

    const base = {
      $extends: vi.fn((extension: unknown) => {
        captured.push(extension);
        return createRaw();
      }),
    };

    return {
      getPrismaMock: vi.fn(() => base),
      baseClientMock: base,
      capturedExtensions: captured,
      createRawClientMock: createRaw,
    };
  },
);

vi.mock('../../../src/config/database.js', () => ({
  getPrisma: getPrismaMock,
}));

import { tenantDb } from '../../../src/config/tenantDatabase.js';
import {
  APPEND_ONLY_MODELS,
  HARD_DELETE_ALLOWED_MODELS,
  SOFT_DELETE_MODELS,
  TENANT_MODELS,
} from '../../../src/constants/tenancy.js';
import { TenantViolationError } from '../../../src/utils/tenantErrors.js';

const FARM_A = randomUUID();
const FARM_B = randomUUID();

const READ_OPERATIONS = [
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
];

function currentHook(): QueryHook {
  const extension = capturedExtensions[capturedExtensions.length - 1] as
    CapturedExtension | undefined;

  if (!extension) {
    throw new Error('Expected tenantDb to call $extends');
  }

  return extension.query.$allModels.$allOperations;
}

async function runOperation(
  params: { model?: string; operation: string; args: unknown },
  options: { includeDeleted?: boolean; farmId?: string } = {},
): Promise<{ passedArgs: unknown; result: unknown }> {
  const farmId = options.farmId ?? FARM_A;
  tenantDb(farmId, { includeDeleted: options.includeDeleted });

  const query = vi.fn<(args: unknown) => Promise<unknown>>().mockResolvedValue({ ok: true });

  const result = await currentHook()({
    model: params.model,
    operation: params.operation,
    args: params.args,
    query,
  });

  return { passedArgs: query.mock.calls[0]?.[0], result };
}

function expectSafeViolation(
  error: unknown,
  model: string,
  operation: string,
  leakedValue?: string,
): void {
  expect(error).toBeInstanceOf(TenantViolationError);
  const violation = error as TenantViolationError;
  expect(violation.model).toBe(model);
  expect(violation.operation).toBe(operation);
  expect(violation.message).toContain(model);
  expect(violation.message).toContain(operation);
  if (leakedValue) {
    expect(violation.message).not.toContain(leakedValue);
  }
}

describe('tenantDb (unit)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    capturedExtensions.length = 0;
    createRawClientMock();
  });

  describe('farmId validation', () => {
    it('rejects non-UUID farmIds before building a client', () => {
      for (const invalid of ['', 'not-a-uuid', '123e4567-e89b-12d3-a456-42661417400', '123']) {
        let thrown: unknown;
        try {
          tenantDb(invalid);
        } catch (error) {
          thrown = error;
        }
        expectSafeViolation(thrown, 'TenantDb', 'tenantDb', invalid);
        expect((thrown as TenantViolationError).message).toMatch(/UUID/);
      }

      expect(getPrismaMock).not.toHaveBeenCalled();
      expect(baseClientMock.$extends).not.toHaveBeenCalled();
    });

    it('accepts a valid UUID and builds an extended client once', () => {
      expect(() => tenantDb(FARM_A)).not.toThrow();
      expect(baseClientMock.$extends).toHaveBeenCalledTimes(1);

      const extension = capturedExtensions[0] as CapturedExtension;
      expect(extension.name).toBe('tenantScope');
      expect(typeof extension.query.$allModels.$allOperations).toBe('function');
    });
  });

  describe('read operations', () => {
    it('injects farmId and deletedAt into every read operation for soft-delete models', async () => {
      for (const operation of READ_OPERATIONS) {
        const { passedArgs } = await runOperation({
          model: 'Task',
          operation,
          args: { where: { status: 'PENDING' }, take: 5 },
        });

        expect(passedArgs).toEqual({
          where: { status: 'PENDING', farmId: FARM_A, deletedAt: null },
          take: 5,
        });
      }
    });

    it('injects farmId without deletedAt for non-soft-delete models and missing where', async () => {
      const { passedArgs } = await runOperation({
        model: 'User',
        operation: 'findMany',
        args: {},
      });
      expect(passedArgs).toEqual({ where: { farmId: FARM_A } });

      const withWhere = await runOperation({
        model: 'User',
        operation: 'findMany',
        args: { where: { role: 'OWNER' } },
      });
      expect(withWhere.passedArgs).toEqual({ where: { role: 'OWNER', farmId: FARM_A } });
    });

    it('keeps AND semantics alongside an OR filter', async () => {
      const { passedArgs } = await runOperation({
        model: 'User',
        operation: 'findMany',
        args: { where: { OR: [{ role: 'OWNER' }, { role: 'MANAGER' }] } },
      });

      expect(passedArgs).toEqual({
        where: { OR: [{ role: 'OWNER' }, { role: 'MANAGER' }], farmId: FARM_A },
      });
    });
  });

  describe('write operations with a where clause', () => {
    it('scopes update and updateMany while keeping data unchanged', async () => {
      const taskId = randomUUID();
      const update = await runOperation({
        model: 'Task',
        operation: 'update',
        args: { where: { id: taskId }, data: { title: 'Updated' } },
      });
      expect(update.passedArgs).toEqual({
        where: { id: taskId, farmId: FARM_A, deletedAt: null },
        data: { title: 'Updated' },
      });

      const updateMany = await runOperation({
        model: 'Task',
        operation: 'updateMany',
        args: { where: { status: 'PENDING' }, data: { status: 'DONE' } },
      });
      expect(updateMany.passedArgs).toEqual({
        where: { status: 'PENDING', farmId: FARM_A, deletedAt: null },
        data: { status: 'DONE' },
      });
    });

    it('scopes delete and deleteMany on hard-delete-allowed models', async () => {
      const alertId = randomUUID();
      const remove = await runOperation({
        model: 'Alert',
        operation: 'delete',
        args: { where: { id: alertId } },
      });
      expect(remove.passedArgs).toEqual({
        where: { id: alertId, farmId: FARM_A },
      });

      const userId = randomUUID();
      const removeMany = await runOperation({
        model: 'RefreshToken',
        operation: 'deleteMany',
        args: { where: { userId } },
      });
      expect(removeMany.passedArgs).toEqual({
        where: { userId, farmId: FARM_A },
      });
    });

    it('rewrites both upsert branches', async () => {
      const upsertId = randomUUID();
      const createdById = randomUUID();
      const dueDate = new Date();
      const { passedArgs } = await runOperation({
        model: 'Task',
        operation: 'upsert',
        args: {
          where: { id: upsertId },
          create: { title: 'Created', dueDate, createdById },
          update: { title: 'Updated' },
        },
      });

      expect(passedArgs).toEqual({
        where: { id: upsertId, farmId: FARM_A, deletedAt: null },
        create: {
          title: 'Created',
          dueDate,
          createdById,
          farmId: FARM_A,
        },
        update: { title: 'Updated' },
      });
    });

    it('accepts matching where.farmId and data.farmId values', async () => {
      const upsertId = randomUUID();
      const { passedArgs } = await runOperation({
        model: 'Task',
        operation: 'upsert',
        args: {
          where: { id: upsertId, farmId: FARM_A },
          create: { title: 'Created', farmId: FARM_A },
          update: { title: 'Updated', farmId: FARM_A },
        },
      });

      expect(passedArgs).toEqual({
        where: { id: upsertId, farmId: FARM_A, deletedAt: null },
        create: { title: 'Created', farmId: FARM_A },
        update: { title: 'Updated', farmId: FARM_A },
      });
    });
  });

  describe('create operations', () => {
    it('sets farmId on create data without mutating caller args', async () => {
      const args = { data: { title: 'New task', dueDate: new Date(), createdById: randomUUID() } };
      const { passedArgs } = await runOperation({
        model: 'Task',
        operation: 'create',
        args,
      });

      expect(passedArgs).toEqual({
        data: { ...args.data, farmId: FARM_A },
      });
      expect('farmId' in args.data).toBe(false);
    });

    it('sets farmId on every createMany and createManyAndReturn item', async () => {
      const createMany = await runOperation({
        model: 'Task',
        operation: 'createMany',
        args: {
          data: [
            { title: 'One', dueDate: new Date(), createdById: randomUUID() },
            { title: 'Two', dueDate: new Date(), createdById: randomUUID() },
          ],
          skipDuplicates: true,
        },
      });
      expect(createMany.passedArgs).toEqual({
        data: [
          expect.objectContaining({ title: 'One', farmId: FARM_A }),
          expect.objectContaining({ title: 'Two', farmId: FARM_A }),
        ],
        skipDuplicates: true,
      });

      const createManyAndReturn = await runOperation({
        model: 'Task',
        operation: 'createManyAndReturn',
        args: { data: [{ title: 'One', dueDate: new Date(), createdById: randomUUID() }] },
      });
      expect(createManyAndReturn.passedArgs).toEqual({
        data: [expect.objectContaining({ title: 'One', farmId: FARM_A })],
      });

      const singleItem = await runOperation({
        model: 'Task',
        operation: 'createMany',
        args: { data: { title: 'Single', farmId: FARM_A } },
      });
      expect(singleItem.passedArgs).toEqual({
        data: { title: 'Single', farmId: FARM_A },
      });
    });

    it('accepts matching data.farmId on create', async () => {
      const { passedArgs } = await runOperation({
        model: 'Task',
        operation: 'create',
        args: { data: { title: 'New', farmId: FARM_A } },
      });

      expect(passedArgs).toEqual({ data: { title: 'New', farmId: FARM_A } });
    });
  });

  describe('cross-tenant argument conflicts', () => {
    it('throws when where.farmId differs from the tenant on reads and writes', async () => {
      const operations: { model: string; operation: string }[] = [
        { model: 'Task', operation: 'findMany' },
        { model: 'Task', operation: 'count' },
        { model: 'Task', operation: 'update' },
        { model: 'Task', operation: 'updateMany' },
        { model: 'Task', operation: 'upsert' },
        { model: 'Alert', operation: 'delete' },
        { model: 'Alert', operation: 'deleteMany' },
      ];

      for (const { model, operation } of operations) {
        let thrown: unknown;
        try {
          await runOperation({
            model,
            operation,
            args: {
              where: { farmId: FARM_B },
              data: { title: 'x' },
              create: { title: 'x' },
              update: { title: 'x' },
            },
          });
        } catch (error) {
          thrown = error;
        }
        expectSafeViolation(thrown, model, operation, FARM_B);
      }
    });

    it('throws when data.farmId differs on create, createMany, upsert create, and update', async () => {
      const cases: { model: string; operation: string; args: unknown }[] = [
        { model: 'Task', operation: 'create', args: { data: { farmId: FARM_B } } },
        {
          model: 'Task',
          operation: 'createMany',
          args: { data: [{ title: 'ok' }, { farmId: FARM_B }] },
        },
        {
          model: 'Task',
          operation: 'upsert',
          args: {
            where: { id: randomUUID() },
            create: { farmId: FARM_B },
            update: { title: 'x' },
          },
        },
        {
          model: 'Task',
          operation: 'update',
          args: { where: { id: randomUUID() }, data: { farmId: FARM_B } },
        },
      ];

      for (const testCase of cases) {
        let thrown: unknown;
        try {
          await runOperation(testCase);
        } catch (error) {
          thrown = error;
        }
        expectSafeViolation(thrown, testCase.model, testCase.operation, FARM_B);
      }
    });
  });

  describe('blocked operations', () => {
    it('blocks update, delete, and upsert on every append-only model', async () => {
      for (const model of APPEND_ONLY_MODELS) {
        for (const operation of ['update', 'updateMany', 'delete', 'deleteMany', 'upsert']) {
          let thrown: unknown;
          try {
            await runOperation({
              model,
              operation,
              args: { where: { id: randomUUID() }, data: {}, create: {}, update: {} },
            });
          } catch (error) {
            thrown = error;
          }
          expectSafeViolation(thrown, model, operation);
          expect((thrown as TenantViolationError).message).toMatch(/reversal/i);
        }
      }
    });

    it('allows creating append-only rows and injects farmId', async () => {
      const inventoryItemId = randomUUID();
      const { passedArgs } = await runOperation({
        model: 'StockMovement',
        operation: 'create',
        args: { data: { inventoryItemId, type: 'STOCK_IN' } },
      });

      expect(passedArgs).toEqual({
        data: { inventoryItemId, type: 'STOCK_IN', farmId: FARM_A },
      });
    });

    it('blocks hard delete on models that are not hard-delete-allowed', async () => {
      for (const model of ['InventoryItem', 'Task', 'User', 'FarmUnit']) {
        for (const operation of ['delete', 'deleteMany']) {
          let thrown: unknown;
          try {
            await runOperation({ model, operation, args: { where: { id: randomUUID() } } });
          } catch (error) {
            thrown = error;
          }
          expectSafeViolation(thrown, model, operation);
          expect((thrown as TenantViolationError).message).toMatch(/soft-delete/i);
        }
      }
    });

    it('allows hard delete on every hard-delete-allowed model', async () => {
      for (const model of HARD_DELETE_ALLOWED_MODELS) {
        for (const operation of ['delete', 'deleteMany']) {
          const rowId = randomUUID();
          const { passedArgs } = await runOperation({
            model,
            operation,
            args: { where: { id: rowId } },
          });
          expect(passedArgs).toEqual({
            where: { id: rowId, farmId: FARM_A },
          });
        }
      }
    });
  });

  describe('includeDeleted option', () => {
    it('only changes deletedAt injection for soft-delete models', async () => {
      for (const operation of ['findMany', 'update', 'updateMany', 'upsert']) {
        const args =
          operation === 'upsert'
            ? { where: { id: randomUUID() }, create: { title: 'c' }, update: { title: 'u' } }
            : { where: { id: randomUUID() }, data: { title: 'u' } };

        const hidden = await runOperation({ model: 'Task', operation, args });
        const visible = await runOperation(
          { model: 'Task', operation, args },
          { includeDeleted: true },
        );

        const hiddenWhere = (hidden.passedArgs as { where: Record<string, unknown> }).where;
        expect(hiddenWhere.farmId).toBe(FARM_A);
        expect(hiddenWhere.deletedAt).toBeNull();
        const visibleWhere = (visible.passedArgs as { where: Record<string, unknown> }).where;
        expect(visibleWhere.farmId).toBe(FARM_A);
        expect(visibleWhere).not.toHaveProperty('deletedAt');
      }
    });

    it('never injects deletedAt for non-soft-delete models', async () => {
      const { passedArgs } = await runOperation(
        { model: 'User', operation: 'findMany', args: {} },
        { includeDeleted: true },
      );

      expect(passedArgs).toEqual({ where: { farmId: FARM_A } });
    });

    it('marks every configured soft-delete model as hidden by default', async () => {
      for (const model of SOFT_DELETE_MODELS) {
        const { passedArgs } = await runOperation({
          model,
          operation: 'findMany',
          args: {},
        });
        expect(passedArgs).toEqual({ where: { farmId: FARM_A, deletedAt: null } });
      }
    });
  });

  describe('global models and unsupported operations', () => {
    it('passes Farm and AuditLog queries through unchanged', async () => {
      const farmArgs = { where: { name: 'Accra Valley' } };
      const farm = await runOperation({
        model: 'Farm',
        operation: 'findMany',
        args: farmArgs,
      });
      expect(farm.passedArgs).toBe(farmArgs);

      const auditArgs = { data: { action: 'LOGIN', farmId: FARM_B } };
      const audit = await runOperation({
        model: 'AuditLog',
        operation: 'create',
        args: auditArgs,
      });
      expect(audit.passedArgs).toBe(auditArgs);

      const farmDelete = await runOperation({
        model: 'Farm',
        operation: 'delete',
        args: { where: { id: FARM_B } },
      });
      expect(farmDelete.passedArgs).toEqual({ where: { id: FARM_B } });
    });

    it('passes operations without a model through unchanged', async () => {
      const args = { where: { anything: true } };
      const { passedArgs } = await runOperation({ operation: 'unknown', args });
      expect(passedArgs).toBe(args);
    });

    it('throws for unclassified models and unsupported tenant operations', async () => {
      let unknownModelError: unknown;
      try {
        await runOperation({ model: 'Mystery', operation: 'findMany', args: {} });
      } catch (error) {
        unknownModelError = error;
      }
      expectSafeViolation(unknownModelError, 'Mystery', 'findMany');

      let unsupportedError: unknown;
      try {
        await runOperation({ model: 'Task', operation: 'findRaw', args: {} });
      } catch (error) {
        unsupportedError = error;
      }
      expectSafeViolation(unsupportedError, 'Task', 'findRaw');
    });
  });

  describe('raw SQL blocking', () => {
    it('blocks all raw SQL methods on the tenant client', () => {
      const db = tenantDb(FARM_A) as unknown as RawSqlClient;
      const methods: (keyof RawSqlClient)[] = [
        '$queryRaw',
        '$queryRawUnsafe',
        '$executeRaw',
        '$executeRawUnsafe',
      ];

      for (const method of methods) {
        let thrown: unknown;
        try {
          void db[method]('SELECT 1');
        } catch (error) {
          thrown = error;
        }
        expectSafeViolation(thrown, 'TenantDb', method);
        expect((thrown as TenantViolationError).message).toMatch(/raw SQL/i);
      }
    });
  });

  it('derives every tenant model with a farmId and excludes global models', () => {
    expect(TENANT_MODELS).toContain('Task');
    expect(TENANT_MODELS).toContain('StockMovement');
    expect(TENANT_MODELS).not.toContain('Farm');
    expect(TENANT_MODELS).not.toContain('AuditLog');
  });
});
