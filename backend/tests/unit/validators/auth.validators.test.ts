import { describe, expect, it } from 'vitest';
import { loginSchema, registerSchema } from '../../../src/validators/auth.validators.js';

describe('auth validators', () => {
  const validRegister = {
    farmName: '  Accra Valley Farm  ',
    firstName: '  Ama\x00  ',
    lastName: '  Mensah  ',
    email: '  AMA@Example.COM  ',
    phone: '  +233201234567  ',
    region: '  Greater Accra  ',
    district: '  Ga East  ',
    password: 'StrongPassword123',
  };

  it('parses and normalizes a valid register payload', () => {
    const parsed = registerSchema.parse(validRegister);
    expect(parsed).toEqual({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@example.com',
      phone: '+233201234567',
      region: 'Greater Accra',
      district: 'Ga East',
      password: 'StrongPassword123',
    });
  });

  it('allows omitting optional phone, region, and district on register', () => {
    const parsed = registerSchema.parse({
      farmName: 'Accra Valley Farm',
      firstName: 'Ama',
      lastName: 'Mensah',
      email: 'ama@example.com',
      password: 'StrongPassword123',
    });
    expect(parsed.phone).toBeUndefined();
    expect(parsed.region).toBeUndefined();
    expect(parsed.district).toBeUndefined();
  });

  it('rejects unknown keys and invalid fields on register', () => {
    expect(registerSchema.safeParse({ ...validRegister, role: 'OWNER' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, farmId: 'abc' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, isActive: true }).success).toBe(false);
    expect(registerSchema.safeParse({ ...validRegister, phone: '1'.repeat(31) }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ ...validRegister, firstName: 'a'.repeat(81) }).success).toBe(
      false,
    );
    expect(registerSchema.safeParse({ ...validRegister, password: 'short' }).success).toBe(false);
  });

  it('parses login payloads and rejects extra keys or empty/oversized passwords', () => {
    expect(loginSchema.parse({ email: '  AMA@Example.COM  ', password: 'x' })).toEqual({
      email: 'ama@example.com',
      password: 'x',
    });

    expect(loginSchema.safeParse({ email: 'ama@example.com', password: '' }).success).toBe(false);
    expect(
      loginSchema.safeParse({ email: 'ama@example.com', password: 'a'.repeat(129) }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({ email: 'ama@example.com', password: 'x', role: 'OWNER' }).success,
    ).toBe(false);
  });
});
