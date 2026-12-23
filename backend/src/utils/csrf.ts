import { generateToken, safeEqual } from './crypto.js';

export function generateCsrfToken(): string {
  return generateToken(32);
}

export function isCsrfTokenValid(
  headerValue: string | undefined,
  cookieValue: string | undefined,
): boolean {
  if (typeof headerValue !== 'string' || typeof cookieValue !== 'string') {
    return false;
  }

  if (headerValue.length === 0 || cookieValue.length === 0) {
    return false;
  }

  if (headerValue.length !== cookieValue.length) {
    return false;
  }

  return safeEqual(headerValue, cookieValue);
}
