import type { EmailAddress } from '../services/email/email.types.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function stripSurroundingQuotes(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1).trim();
  }
  return value;
}

export function parseFromAddress(value: string): EmailAddress {
  const trimmed = value.trim();

  if (trimmed.length === 0) {
    throw new Error('Invalid email address: value is empty');
  }

  const angleMatch = /^(.*?)\s*<([^<>]*)>$/.exec(trimmed);
  if (angleMatch !== null) {
    const rawName = angleMatch[1]?.trim() ?? '';
    const email = angleMatch[2]?.trim() ?? '';

    if (rawName.length === 0) {
      throw new Error('Invalid email address: missing display name before "<"');
    }

    if (/[<>]/.test(rawName)) {
      throw new Error('Invalid email address: display name contains angle brackets');
    }

    if (!EMAIL_PATTERN.test(email)) {
      throw new Error(`Invalid email address: "${email}" is not a valid email`);
    }

    const name = stripSurroundingQuotes(rawName);
    if (name.length === 0) {
      throw new Error('Invalid email address: display name is empty');
    }

    return { name, email };
  }

  if (/[<>]/.test(trimmed) || !EMAIL_PATTERN.test(trimmed)) {
    throw new Error(`Invalid email address: "${value}" is not valid`);
  }

  return { email: trimmed };
}
