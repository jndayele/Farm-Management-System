import { z } from 'zod';
import { COMMON_PASSWORDS } from '../constants/commonPasswords.js';
import { ValidationError } from '../utils/errors.js';

export const passwordSchema = z
  .string({ error: 'Password must be a string' })
  .min(10, { error: 'Password must be at least 10 characters' })
  .max(128, { error: 'Password must be at most 128 characters' })
  .regex(/[A-Za-z]/, { error: 'Password must contain at least one letter' })
  .regex(/[0-9]/, { error: 'Password must contain at least one digit' });

export interface PasswordContext {
  email?: string;
  firstName?: string;
  lastName?: string;
}

const COMMON_PASSWORD_SET = new Set<string>(COMMON_PASSWORDS);

function reject(message: string): never {
  throw new ValidationError('Password is not acceptable', [{ path: 'password', message }]);
}

export function assertPasswordAcceptable(password: string, context: PasswordContext): void {
  const normalized = password.toLowerCase();

  if (context.email) {
    const localPart = context.email.trim().toLowerCase().split('@')[0] ?? '';
    if (localPart.length >= 4 && (normalized === localPart || normalized.includes(localPart))) {
      reject('Password must not contain your email address');
    }
  }

  const firstName = context.firstName?.trim().toLowerCase();
  const lastName = context.lastName?.trim().toLowerCase();

  if ((firstName && normalized === firstName) || (lastName && normalized === lastName)) {
    reject('Password must not be your first or last name');
  }

  if (COMMON_PASSWORD_SET.has(normalized)) {
    reject('Password is too common; choose a less predictable password');
  }
}
