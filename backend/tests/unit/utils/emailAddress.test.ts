import { describe, expect, it } from 'vitest';
import { parseFromAddress } from '../../../src/utils/emailAddress.js';

describe('parseFromAddress', () => {
  it('parses a bare email address and trims whitespace', () => {
    expect(parseFromAddress('  no-reply@example.com  ')).toEqual({ email: 'no-reply@example.com' });
  });

  it('parses a display name with an email address', () => {
    expect(parseFromAddress('Farm Management <no-reply@example.com>')).toEqual({
      name: 'Farm Management',
      email: 'no-reply@example.com',
    });
  });

  it('strips surrounding quotes from a display name', () => {
    expect(parseFromAddress('"Farm, Inc." <no-reply@example.com>')).toEqual({
      name: 'Farm, Inc.',
      email: 'no-reply@example.com',
    });
  });

  it.each([
    ['', 'value is empty'],
    ['   ', 'value is empty'],
    ['not-an-email', 'is not valid'],
    ['a@b', 'is not valid'],
    ['Name <not-an-email>', 'is not a valid email'],
    ['<no-reply@example.com>', 'missing display name'],
    ['"" <no-reply@example.com>', 'display name is empty'],
    ['Name <with <inside@example.com>', 'display name contains angle brackets'],
    ['Name <no-reply@example.com> trailing', 'is not valid'],
  ])('throws a clear error for invalid input %j', (input, messagePart) => {
    expect(() => parseFromAddress(input)).toThrow(messagePart);
    expect(() => parseFromAddress(input)).toThrow(Error);
  });
});
