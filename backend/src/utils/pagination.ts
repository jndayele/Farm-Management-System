import { z } from 'zod';

export type SortOrder = 'asc' | 'desc';

export interface ListQueryOptions<TExtra extends z.ZodRawShape = z.ZodRawShape> {
  sortableFields: readonly string[];
  defaultSort: string;
  defaultOrder?: SortOrder;
  extra?: TExtra;
}

function queryInt(options: { defaultValue: number; min: number; max?: number }) {
  return z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') {
        return options.defaultValue;
      }
      if (typeof val === 'number') {
        return val;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '') {
          return options.defaultValue;
        }
        return Number(trimmed);
      }
      return Number.NaN;
    },
    (() => {
      let schema = z.number().int().min(options.min);
      if (options.max !== undefined) {
        schema = schema.max(options.max);
      }
      return schema;
    })(),
  );
}

export function createListQuerySchema<TExtra extends z.ZodRawShape = Record<string, never>>(
  options: ListQueryOptions<TExtra>,
) {
  if (options.sortableFields.length === 0) {
    throw new Error('sortableFields must contain at least one field');
  }

  const [firstField, ...restFields] = options.sortableFields as [string, ...string[]];
  const sortEnum = z.enum([firstField, ...restFields]);

  const baseSchema = z.object({
    page: queryInt({ defaultValue: 1, min: 1 }),
    limit: queryInt({ defaultValue: 20, min: 1, max: 100 }),
    sortBy: z.preprocess(
      (val) => (val === undefined || val === '' ? options.defaultSort : val),
      sortEnum,
    ),
    order: z.preprocess(
      (val) => (val === undefined || val === '' ? (options.defaultOrder ?? 'desc') : val),
      z.enum(['asc', 'desc']),
    ),
    search: z.preprocess((val) => {
      if (typeof val !== 'string') {
        return val;
      }
      const trimmed = val.trim();
      return trimmed === '' ? undefined : trimmed;
    }, z.string().max(100).optional()),
  });

  if (options.extra) {
    return baseSchema.extend(options.extra);
  }

  return baseSchema;
}

export function toSkipTake(params: { page: number; limit: number }): {
  skip: number;
  take: number;
} {
  return {
    skip: (params.page - 1) * params.limit,
    take: params.limit,
  };
}

export function toOrderBy<TField extends string>(params: {
  sortBy: TField;
  order: SortOrder;
}): Record<TField, SortOrder> {
  return { [params.sortBy]: params.order } as Record<TField, SortOrder>;
}
