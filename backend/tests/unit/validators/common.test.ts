import { describe, expect, it } from 'vitest';
import {
  dateOnlySchema,
  emailSchema,
  idParamSchema,
  isoDateSchema,
  moneySchema,
  quantitySchema,
  safeString,
  uuidSchema,
} from '../../../src/validators/common.js';

describe('common validators', () => {
  it('safeString trims, strips control chars, and enforces min/max', () => {
    const schema = safeString({ min: 2, max: 10 });
    expect(schema.parse('  hi\x00!  ')).toBe('hi!');
    expect(schema.safeParse('a').success).toBe(false);
    expect(schema.safeParse('12345678901').success).toBe(false);
  });

  it('validates uuidSchema and idParamSchema', () => {
    const validUuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(uuidSchema.parse(validUuid)).toBe(validUuid);
    expect(idParamSchema.parse({ id: validUuid })).toEqual({ id: validUuid });
    expect(uuidSchema.safeParse('not-a-uuid').success).toBe(false);
  });

  it('emailSchema trims, lowercases, and enforces max length', () => {
    expect(emailSchema.parse('  Farmer@Example.COM  ')).toBe('farmer@example.com');
    expect(emailSchema.safeParse('not-an-email').success).toBe(false);
    expect(emailSchema.safeParse(`${'a'.repeat(250)}@example.com`).success).toBe(false);
  });

  it('moneySchema allows non-negative numbers with at most 2 decimals', () => {
    expect(moneySchema.parse(0)).toBe(0);
    expect(moneySchema.parse(19.99)).toBe(19.99);
    expect(moneySchema.parse(0.29)).toBe(0.29);
    expect(moneySchema.safeParse(-1).success).toBe(false);
    expect(moneySchema.safeParse(10.123).success).toBe(false);
    expect(moneySchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
  });

  it('quantitySchema allows positive numbers with at most 3 decimals', () => {
    expect(quantitySchema.parse(0.001)).toBe(0.001);
    expect(quantitySchema.parse(25.125)).toBe(25.125);
    expect(quantitySchema.safeParse(0).success).toBe(false);
    expect(quantitySchema.safeParse(-5).success).toBe(false);
    expect(quantitySchema.safeParse(1.1234).success).toBe(false);
  });

  it('isoDateSchema coerces ISO strings and Date objects and rejects invalid dates', () => {
    const parsed = isoDateSchema.parse('2026-05-15T10:30:00.000Z');
    expect(parsed).toBeInstanceOf(Date);
    expect(parsed.toISOString()).toBe('2026-05-15T10:30:00.000Z');

    const now = new Date();
    expect(isoDateSchema.parse(now)).toEqual(now);
    expect(isoDateSchema.safeParse('not-a-date').success).toBe(false);
    expect(isoDateSchema.safeParse('').success).toBe(false);
  });

  it('dateOnlySchema validates YYYY-MM-DD format and real calendar dates', () => {
    expect(dateOnlySchema.parse('2026-02-28')).toBe('2026-02-28');
    expect(dateOnlySchema.safeParse('2026-02-30').success).toBe(false);
    expect(dateOnlySchema.safeParse('2026-13-01').success).toBe(false);
    expect(dateOnlySchema.safeParse('2026/02/28').success).toBe(false);
  });
});
