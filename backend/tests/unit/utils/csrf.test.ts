import { describe, expect, it } from 'vitest';
import { generateCsrfToken, isCsrfTokenValid } from '../../../src/utils/csrf.js';

describe('csrf helpers', () => {
  it('generates unique base64url tokens of 32 random bytes', () => {
    const tokens = new Set<string>();
    for (let i = 0; i < 20; i += 1) {
      const token = generateCsrfToken();
      expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
      tokens.add(token);
    }

    expect(tokens.size).toBe(20);
  });

  it('accepts a matching header and cookie pair', () => {
    const token = generateCsrfToken();

    expect(isCsrfTokenValid(token, token)).toBe(true);
  });

  it('rejects mismatched tokens', () => {
    const token = generateCsrfToken();
    const other = generateCsrfToken();

    expect(isCsrfTokenValid(token, other)).toBe(false);
  });

  it('rejects empty values', () => {
    expect(isCsrfTokenValid('', '')).toBe(false);
    expect(isCsrfTokenValid('token', '')).toBe(false);
    expect(isCsrfTokenValid('', 'token')).toBe(false);
  });

  it('rejects values of different lengths', () => {
    const token = generateCsrfToken();

    expect(isCsrfTokenValid(token, token.slice(0, -1))).toBe(false);
    expect(isCsrfTokenValid(`${token}x`, token)).toBe(false);
  });

  it('rejects missing values', () => {
    const token = generateCsrfToken();

    expect(isCsrfTokenValid(undefined, token)).toBe(false);
    expect(isCsrfTokenValid(token, undefined)).toBe(false);
    expect(isCsrfTokenValid(undefined, undefined)).toBe(false);
  });
});
