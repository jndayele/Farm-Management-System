import type { CookieOptions, Request, Response } from 'express';
import { getEnv } from '../config/env.js';
import { COOKIE_NAMES } from '../constants/auth.js';
import { REFRESH_COOKIE_PATH } from '../constants/security.js';

const MILLISECONDS_PER_MINUTE = 60 * 1000;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

export interface AuthCookieTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}

function sharedCookieOptions(): CookieOptions {
  const env = getEnv();
  const options: CookieOptions = {
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
  };

  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

export function setAuthCookies(res: Response, tokens: AuthCookieTokens): void {
  const env = getEnv();
  const shared = sharedCookieOptions();

  res.cookie(COOKIE_NAMES.ACCESS, tokens.accessToken, {
    ...shared,
    httpOnly: true,
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL_MINUTES * MILLISECONDS_PER_MINUTE,
  });

  res.cookie(COOKIE_NAMES.REFRESH, tokens.refreshToken, {
    ...shared,
    httpOnly: true,
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * MILLISECONDS_PER_DAY,
  });

  res.cookie(COOKIE_NAMES.CSRF, tokens.csrfToken, {
    ...shared,
    httpOnly: false,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * MILLISECONDS_PER_DAY,
  });
}

export function clearAuthCookies(res: Response): void {
  const shared = sharedCookieOptions();

  res.clearCookie(COOKIE_NAMES.ACCESS, { ...shared, path: '/' });
  res.clearCookie(COOKIE_NAMES.REFRESH, { ...shared, path: REFRESH_COOKIE_PATH });
  res.clearCookie(COOKIE_NAMES.CSRF, { ...shared, path: '/' });
}

function readCookie(req: Request, name: string): string | undefined {
  const cookies: unknown = req.cookies;
  if (typeof cookies !== 'object' || cookies === null) {
    return undefined;
  }

  const value = (cookies as Record<string, unknown>)[name];
  return typeof value === 'string' ? value : undefined;
}

export function readAccessCookie(req: Request): string | undefined {
  return readCookie(req, COOKIE_NAMES.ACCESS);
}

export function readRefreshCookie(req: Request): string | undefined {
  return readCookie(req, COOKIE_NAMES.REFRESH);
}

export function readCsrfCookie(req: Request): string | undefined {
  return readCookie(req, COOKIE_NAMES.CSRF);
}
