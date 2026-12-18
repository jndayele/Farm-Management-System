import { z } from 'zod';
import { stripControlChars } from '../utils/sanitize.js';

export function safeString(options?: { min?: number; max?: number }) {
  let schema = z.string();
  if (options?.min !== undefined) {
    schema = schema.min(options.min);
  }
  if (options?.max !== undefined) {
    schema = schema.max(options.max);
  }

  return z.preprocess(
    (val) => (typeof val === 'string' ? stripControlChars(val).trim() : val),
    schema,
  );
}

export const uuidSchema = z.uuid();

export const idParamSchema = z.object({
  id: uuidSchema,
});

export const emailSchema = z.preprocess(
  (val) => (typeof val === 'string' ? val.trim().toLowerCase() : val),
  z.email().max(254),
);

function hasAtMostDecimals(value: number, maxDecimals: number): boolean {
  const factor = 10 ** maxDecimals;
  return Math.abs(value * factor - Math.round(value * factor)) < 1e-7;
}

export const moneySchema = z
  .number()
  .finite()
  .min(0)
  .refine((val) => hasAtMostDecimals(val, 2), {
    error: 'Must have at most 2 decimal places',
  });

export const quantitySchema = z
  .number()
  .finite()
  .positive()
  .refine((val) => hasAtMostDecimals(val, 3), {
    error: 'Must have at most 3 decimal places',
  });

export const isoDateSchema = z.preprocess(
  (val) => {
    if (val instanceof Date) {
      return val;
    }
    if (typeof val === 'string' && val.trim().length > 0) {
      return new Date(val);
    }
    return new Date(Number.NaN);
  },
  z.date().refine((date) => !Number.isNaN(date.getTime()), {
    error: 'Invalid ISO date',
  }),
);

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const dateOnlySchema = z
  .string()
  .regex(DATE_ONLY_REGEX, { error: 'Must be a valid YYYY-MM-DD date' })
  .refine(
    (val) => {
      const [yearStr, monthStr, dayStr] = val.split('-');
      const year = Number(yearStr);
      const month = Number(monthStr);
      const day = Number(dayStr);
      const date = new Date(Date.UTC(year, month - 1, day));
      return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() + 1 === month &&
        date.getUTCDate() === day
      );
    },
    { error: 'Must be a valid calendar date' },
  );
