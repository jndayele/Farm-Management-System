import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/utils/errors.js';
import { assertPasswordAcceptable, passwordSchema } from '../../../src/validators/password.js';

function captureValidationError(fn: () => void): ValidationError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ValidationError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected ValidationError to be thrown');
}

describe('passwordSchema', () => {
  it('rejects passwords shorter than 10 characters', () => {
    expect(passwordSchema.safeParse('abcdefgh1').success).toBe(false);
  });

  it('accepts a 10-character password containing a letter and a digit', () => {
    const result = passwordSchema.safeParse('abcdefgh12');
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toBe('abcdefgh12');
    }
  });

  it('rejects passwords without a digit', () => {
    expect(passwordSchema.safeParse('abcdefghij').success).toBe(false);
  });

  it('rejects passwords longer than 128 characters', () => {
    const tooLong = `${'a'.repeat(127)}1`;
    expect(tooLong).toHaveLength(128);
    expect(passwordSchema.safeParse(tooLong).success).toBe(true);
    expect(passwordSchema.safeParse(`a${tooLong}`).success).toBe(false);
  });

  it('does not trim leading spaces', () => {
    const password = '  abcdefg1';
    const result = passwordSchema.safeParse(password);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toBe(password);
    }
  });
});

describe('assertPasswordAcceptable', () => {
  it('rejects a password containing the email local part when it is 4+ characters', () => {
    const password = 'myfarmer123';
    const error = captureValidationError(() =>
      assertPasswordAcceptable(password, { email: 'farmer@example.com' }),
    );

    expect(error.statusCode).toBe(422);
    expect(error.details).toEqual([
      { path: 'password', message: 'Password must not contain your email address' },
    ]);
    expect(JSON.stringify(error.details)).not.toContain(password);
    expect(error.message).not.toContain(password);
  });

  it('ignores email local parts shorter than 4 characters', () => {
    expect(() =>
      assertPasswordAcceptable('TractorHarvest42', { email: 'ab@example.com' }),
    ).not.toThrow();
  });

  it('rejects a password equal to the first name case-insensitively', () => {
    const error = captureValidationError(() =>
      assertPasswordAcceptable('JONATHAN', { firstName: 'Jonathan' }),
    );

    expect(error.statusCode).toBe(422);
    expect(error.details?.[0]?.path).toBe('password');
    expect(error.details?.[0]?.message).toContain('first or last name');
    expect(JSON.stringify(error.details)).not.toContain('JONATHAN');
  });

  it('rejects a password equal to the last name case-insensitively', () => {
    const error = captureValidationError(() =>
      assertPasswordAcceptable('mensah', { lastName: 'Mensah' }),
    );

    expect(error.statusCode).toBe(422);
    expect(error.details?.[0]?.path).toBe('password');
    expect(JSON.stringify(error.details)).not.toContain('mensah');
  });

  it('rejects passwords from the common password list case-insensitively', () => {
    const error = captureValidationError(() => assertPasswordAcceptable('Password123', {}));

    expect(error.statusCode).toBe(422);
    expect(error.details?.[0]?.path).toBe('password');
    expect(error.details?.[0]?.message).toContain('too common');
    expect(JSON.stringify(error.details)).not.toContain('Password123');
  });

  it('accepts a strong password that does not match any rejection rule', () => {
    expect(() =>
      assertPasswordAcceptable('TractorHarvest42', {
        email: 'farmer@example.com',
        firstName: 'Ama',
        lastName: 'Owusu',
      }),
    ).not.toThrow();
  });
});
