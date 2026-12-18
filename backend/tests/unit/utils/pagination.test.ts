import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createListQuerySchema, toOrderBy, toSkipTake } from '../../../src/utils/pagination.js';

describe('pagination helpers', () => {
  const schema = createListQuerySchema({
    sortableFields: ['createdAt', 'name'] as const,
    defaultSort: 'createdAt',
    defaultOrder: 'desc',
    extra: {
      status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
    },
  });

  it('applies defaults when query is empty', () => {
    const parsed = schema.parse({});

    expect(parsed).toEqual({
      page: 1,
      limit: 20,
      sortBy: 'createdAt',
      order: 'desc',
      search: undefined,
      status: undefined,
    });
  });

  it('parses valid query params and merges extra fields', () => {
    const parsed = schema.parse({
      page: '3',
      limit: '50',
      sortBy: 'name',
      order: 'asc',
      search: '  maize  ',
      status: 'ACTIVE',
    });

    expect(parsed).toEqual({
      page: 3,
      limit: 50,
      sortBy: 'name',
      order: 'asc',
      search: 'maize',
      status: 'ACTIVE',
    });
  });

  it('rejects out-of-bounds page and limit', () => {
    expect(schema.safeParse({ page: '0' }).success).toBe(false);
    expect(schema.safeParse({ limit: '0' }).success).toBe(false);
    expect(schema.safeParse({ limit: '101' }).success).toBe(false);
    expect(schema.safeParse({ page: 'abc' }).success).toBe(false);
  });

  it('rejects invalid sortBy values', () => {
    expect(schema.safeParse({ sortBy: 'passwordHash' }).success).toBe(false);
  });

  it('throws if sortableFields is empty', () => {
    expect(() =>
      createListQuerySchema({
        sortableFields: [],
        defaultSort: 'createdAt',
      }),
    ).toThrow(/sortableFields/);
  });

  it('computes skip/take and Prisma orderBy', () => {
    expect(toSkipTake({ page: 1, limit: 20 })).toEqual({ skip: 0, take: 20 });
    expect(toSkipTake({ page: 3, limit: 15 })).toEqual({ skip: 30, take: 15 });
    expect(toOrderBy({ sortBy: 'createdAt', order: 'desc' })).toEqual({ createdAt: 'desc' });
  });
});
