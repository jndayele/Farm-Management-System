import { Prisma } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import {
  APPEND_ONLY_MODELS,
  SOFT_DELETE_MODELS,
  TENANT_MODELS,
} from '../../../src/constants/tenancy.js';
import { closeTestPrisma, getTestPrisma } from '../../helpers/db.js';

interface ColumnRow {
  table_name: string;
  data_type: string;
  column_default: string | null;
  is_nullable: string;
}

interface UniqueIndexRow {
  tablename: string;
  indexname: string;
  indexdef: string;
}

interface ForeignKeyRow {
  conname: string;
  source_table: string;
  target_table: string;
  source_columns: string[];
  target_columns: string[];
}

const models = Prisma.dmmf.datamodel.models;

function toSnakeCase(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
}

function pluralize(value: string): string {
  if (value.endsWith('y')) {
    return `${value.slice(0, -1)}ies`;
  }
  if (/(ch|sh|x|z|s)$/.test(value)) {
    return `${value}es`;
  }
  return `${value}s`;
}

const SINGULAR_TABLE_EXCEPTIONS: Record<string, string> = {
  AuditLog: 'audit_log',
  Production: 'production',
};

function expectedTableName(modelName: string): string {
  return SINGULAR_TABLE_EXCEPTIONS[modelName] ?? pluralize(toSnakeCase(modelName));
}

describe('final schema audit (integration)', () => {
  const prisma = getTestPrisma();

  afterAll(async () => {
    await closeTestPrisma();
  });

  it('gives every model a UUID id with gen_random_uuid(), a snake_case table map, and createdAt', async () => {
    const idColumns = await prisma.$queryRaw<ColumnRow[]>`
      SELECT table_name, data_type, column_default, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'id'
    `;
    const idByTable = new Map(idColumns.map((row) => [row.table_name, row]));

    for (const model of models) {
      const idField = model.fields.find((field) => field.name === 'id');
      expect(idField, `${model.name} must have an id field`).toBeDefined();

      expect(model.dbName, `${model.name} must have @@map`).toBeTypeOf('string');
      expect(model.dbName, `${model.name} must map to snake_case plural`).toBe(
        expectedTableName(model.name),
      );
      expect(model.dbName).toMatch(/^[a-z][a-z0-9_]*$/);

      const idColumn = model.dbName ? idByTable.get(model.dbName) : undefined;
      expect(idColumn, `${model.name} must have an id column in the database`).toBeDefined();
      expect(idColumn?.data_type, `${model.name}.id must be uuid`).toBe('uuid');
      expect(
        idColumn?.column_default ?? '',
        `${model.name}.id must default to gen_random_uuid()`,
      ).toMatch(/gen_random_uuid\(\)/);
      expect(idColumn?.is_nullable, `${model.name}.id must be NOT NULL`).toBe('NO');

      expect(
        model.fields.some((field) => field.name === 'createdAt'),
        `${model.name} must have createdAt`,
      ).toBe(true);
    }
  });

  it('requires farmId and a unique (farmId, id) for every model except Farm and AuditLog', async () => {
    const farmIdColumns = await prisma.$queryRaw<ColumnRow[]>`
      SELECT table_name, data_type, column_default, is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'farm_id'
    `;
    const farmIdByTable = new Map(farmIdColumns.map((row) => [row.table_name, row]));

    const uniqueIndexes = await prisma.$queryRaw<UniqueIndexRow[]>`
      SELECT tablename, indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public' AND indexdef LIKE 'CREATE UNIQUE INDEX%'
    `;
    const uniqueIndexesByTable = new Map<string, UniqueIndexRow[]>();
    for (const index of uniqueIndexes) {
      const list = uniqueIndexesByTable.get(index.tablename) ?? [];
      list.push(index);
      uniqueIndexesByTable.set(index.tablename, list);
    }

    for (const model of models) {
      if (model.name === 'Farm' || model.name === 'AuditLog') {
        continue;
      }

      const farmIdField = model.fields.find((field) => field.name === 'farmId');
      expect(farmIdField, `${model.name} must have farmId`).toBeDefined();

      const tableName = model.dbName ?? '';
      const farmIdColumn = farmIdByTable.get(tableName);
      expect(farmIdColumn, `${tableName} must have farm_id column`).toBeDefined();
      expect(farmIdColumn?.data_type, `${tableName}.farm_id must be uuid`).toBe('uuid');
      expect(farmIdColumn?.is_nullable, `${tableName}.farm_id must be required`).toBe('NO');

      const hasCompositeUnique = (uniqueIndexesByTable.get(tableName) ?? []).some(
        (index) => index.indexdef.includes('(farm_id, id)') && !index.indexdef.includes('WHERE'),
      );
      expect(hasCompositeUnique, `${tableName} must have a unique index on (farm_id, id)`).toBe(
        true,
      );
    }
  });

  it('has exactly SOFT_DELETE_MODELS with deletedAt', () => {
    const softDeleteModels = models
      .filter((model) => model.fields.some((field) => field.name === 'deletedAt'))
      .map((model) => model.name)
      .sort();

    expect(softDeleteModels).toEqual([...SOFT_DELETE_MODELS].sort());
  });

  it('has neither updatedAt nor deletedAt on append-only models', () => {
    for (const modelName of APPEND_ONLY_MODELS) {
      const model = models.find((candidate) => candidate.name === modelName);
      expect(model, `${modelName} must exist`).toBeDefined();

      const fieldNames = new Set(model?.fields.map((field) => field.name) ?? []);
      expect(fieldNames.has('updatedAt'), `${modelName} must not have updatedAt`).toBe(false);
      expect(fieldNames.has('deletedAt'), `${modelName} must not have deletedAt`).toBe(false);
    }
  });

  it('uses composite tenant-safe foreign keys including farm_id between tenant tables', async () => {
    const foreignKeys = await prisma.$queryRaw<ForeignKeyRow[]>`
      SELECT
        c.conname::text AS conname,
        src.relname::text AS source_table,
        tgt.relname::text AS target_table,
        (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
        ) AS source_columns,
        (
          SELECT array_agg(a.attname::text ORDER BY k.ord)
          FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum
        ) AS target_columns
      FROM pg_constraint c
      JOIN pg_class src ON src.oid = c.conrelid
      JOIN pg_class tgt ON tgt.oid = c.confrelid
      JOIN pg_namespace n ON n.oid = src.relnamespace
      WHERE c.contype = 'f' AND n.nspname = 'public'
    `;

    const tenantTableNames = new Set(
      models
        .filter((model) => TENANT_MODELS.includes(model.name))
        .map((model) => model.dbName)
        .filter((dbName): dbName is string => typeof dbName === 'string'),
    );

    const tenantForeignKeys = foreignKeys.filter(
      (foreignKey) =>
        tenantTableNames.has(foreignKey.source_table) &&
        tenantTableNames.has(foreignKey.target_table),
    );
    expect(tenantForeignKeys.length).toBeGreaterThan(0);

    const violations: string[] = [];
    for (const foreignKey of tenantForeignKeys) {
      const sourceColumns = foreignKey.source_columns;
      const targetColumns = foreignKey.target_columns;
      const isComposite = sourceColumns.length > 1 && targetColumns.length > 1;
      const includesFarmId = sourceColumns.includes('farm_id') && targetColumns.includes('farm_id');

      if (!isComposite || !includesFarmId) {
        violations.push(
          `${foreignKey.conname} (${foreignKey.source_table} [${sourceColumns.join(', ')}] -> ` +
            `${foreignKey.target_table} [${targetColumns.join(', ')}])`,
        );
      }
    }

    expect(
      violations,
      `Tenant-to-tenant foreign keys must be composite and include farm_id:\n${violations.join('\n')}`,
    ).toEqual([]);
  });
});
