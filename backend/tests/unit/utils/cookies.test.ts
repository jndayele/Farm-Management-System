import type { CookieOptions, Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetEnvCache } from '../../../src/config/env.js';
import { COOKIE_NAMES } from '../../../src/constants/auth.js';
import { REFRESH_COOKIE_PATH } from '../../../src/constants/security.js';
import {
  clearAuthCookies,
  readAccessCookie,
  readCsrfCookie,
  readRefreshCookie,
  setAuthCookies,
} from '../../../src/utils/cookies.js';

interface SetCookieCall {
  name: string;
  value: string;
  options: CookieOptions;
}

interface ClearCookieCall {
  name: string;
  options: CookieOptions | undefined;
}

function createFakeRes(): {
  res: Response;
  setCalls: SetCookieCall[];
  clearCalls: ClearCookieCall[];
} {
  const setCalls: SetCookieCall[] = [];
  const clearCalls: ClearCookieCall[] = [];
  const fake = {
    cookie(name: string, value: string, options: CookieOptions) {
      setCalls.push({ name, value, options });
      return fake;
    },
    clearCookie(name: string, options?: CookieOptions) {
      clearCalls.push({ name, options });
      return fake;
    },
  };

  return { res: fake as unknown as Response, setCalls, clearCalls };
}

const TOKENS = {
  accessToken: 'access-token-value',
  refreshToken: 'refresh-token-value',
  csrfToken: 'csrf-token-value',
};

const ORIGINAL_ENV = {
  COOKIE_SECURE: process.env['COOKIE_SECURE'],
  COOKIE_SAMESITE: process.env['COOKIE_SAMESITE'],
  COOKIE_DOMAIN: process.env['COOKIE_DOMAIN'],
  ACCESS_TOKEN_TTL_MINUTES: process.env['ACCESS_TOKEN_TTL_MINUTES'],
  REFRESH_TOKEN_TTL_DAYS: process.env['REFRESH_TOKEN_TTL_DAYS'],
};

describe('cookies helpers', () => {
  beforeEach(() => {
    resetEnvCache();
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    resetEnvCache();
  });

  it('sets all three cookies with secure=false, SameSite lax and no domain by default', () => {
    process.env['COOKIE_SECURE'] = 'false';
    process.env['COOKIE_SAMESITE'] = 'lax';
    delete process.env['COOKIE_DOMAIN'];
    resetEnvCache();

    const { res, setCalls } = createFakeRes();
    setAuthCookies(res, TOKENS);

    expect(setCalls).toEqual([
      {
        name: COOKIE_NAMES.ACCESS,
        value: TOKENS.accessToken,
        options: {
          httpOnly: true,
          path: '/',
          maxAge: 15 * 60 * 1000,
          secure: false,
          sameSite: 'lax',
        },
      },
      {
        name: COOKIE_NAMES.REFRESH,
        value: TOKENS.refreshToken,
        options: {
          httpOnly: true,
          path: REFRESH_COOKIE_PATH,
          maxAge: 7 * 24 * 60 * 60 * 1000,
          secure: false,
          sameSite: 'lax',
        },
      },
      {
        name: COOKIE_NAMES.CSRF,
        value: TOKENS.csrfToken,
        options: {
          httpOnly: false,
          path: '/',
          maxAge: 7 * 24 * 60 * 60 * 1000,
          secure: false,
          sameSite: 'lax',
        },
      },
    ]);
    expect(setCalls[0]?.options).not.toHaveProperty('domain');
    expect(setCalls[1]?.options).not.toHaveProperty('domain');
    expect(setCalls[2]?.options).not.toHaveProperty('domain');
  });

  it('applies secure=true, SameSite none, domain and custom TTLs to every cookie', () => {
    process.env['COOKIE_SECURE'] = 'true';
    process.env['COOKIE_SAMESITE'] = 'none';
    process.env['COOKIE_DOMAIN'] = '.example.com';
    process.env['ACCESS_TOKEN_TTL_MINUTES'] = '30';
    process.env['REFRESH_TOKEN_TTL_DAYS'] = '2';
    resetEnvCache();

    const { res, setCalls } = createFakeRes();
    setAuthCookies(res, TOKENS);

    expect(setCalls).toHaveLength(3);
    for (const call of setCalls) {
      expect(call.options.secure).toBe(true);
      expect(call.options.sameSite).toBe('none');
      expect(call.options.domain).toBe('.example.com');
    }

    expect(setCalls[0]?.options.maxAge).toBe(30 * 60 * 1000);
    expect(setCalls[1]?.options.maxAge).toBe(2 * 24 * 60 * 60 * 1000);
    expect(setCalls[2]?.options.maxAge).toBe(2 * 24 * 60 * 60 * 1000);
  });

  it('scopes the refresh cookie to the auth path and keeps the CSRF cookie readable by JS', () => {
    const { res, setCalls } = createFakeRes();
    setAuthCookies(res, TOKENS);

    const access = setCalls.find((call) => call.name === COOKIE_NAMES.ACCESS);
    const refresh = setCalls.find((call) => call.name === COOKIE_NAMES.REFRESH);
    const csrf = setCalls.find((call) => call.name === COOKIE_NAMES.CSRF);

    expect(access?.options.path).toBe('/');
    expect(access?.options.httpOnly).toBe(true);
    expect(refresh?.options.path).toBe('/api/v1/auth');
    expect(refresh?.options.path).toBe(REFRESH_COOKIE_PATH);
    expect(refresh?.options.httpOnly).toBe(true);
    expect(csrf?.options.path).toBe('/');
    expect(csrf?.options.httpOnly).toBe(false);
  });

  it('clears all three cookies with the same path, domain, SameSite and Secure attributes', () => {
    process.env['COOKIE_SECURE'] = 'true';
    process.env['COOKIE_SAMESITE'] = 'none';
    process.env['COOKIE_DOMAIN'] = '.example.com';
    resetEnvCache();

    const { res, setCalls, clearCalls } = createFakeRes();
    setAuthCookies(res, TOKENS);
    clearAuthCookies(res);

    expect(clearCalls.map((call) => call.name)).toEqual([
      COOKIE_NAMES.ACCESS,
      COOKIE_NAMES.REFRESH,
      COOKIE_NAMES.CSRF,
    ]);

    for (const clearCall of clearCalls) {
      const setCall = setCalls.find((call) => call.name === clearCall.name);
      expect(setCall).toBeDefined();
      expect(clearCall.options).toEqual({
        path: setCall?.options.path,
        domain: setCall?.options.domain,
        sameSite: setCall?.options.sameSite,
        secure: setCall?.options.secure,
      });
    }

    expect(clearCalls[0]?.options?.path).toBe('/');
    expect(clearCalls[1]?.options?.path).toBe(REFRESH_COOKIE_PATH);
    expect(clearCalls[2]?.options?.path).toBe('/');
  });

  it('omits domain when clearing cookies if COOKIE_DOMAIN is unset', () => {
    process.env['COOKIE_DOMAIN'] = '';
    resetEnvCache();

    const { res, clearCalls } = createFakeRes();
    clearAuthCookies(res);

    for (const call of clearCalls) {
      expect(call.options).not.toHaveProperty('domain');
    }
  });

  it('reads access, refresh and CSRF cookies from req.cookies', () => {
    const req = {
      cookies: {
        [COOKIE_NAMES.ACCESS]: 'access-value',
        [COOKIE_NAMES.REFRESH]: 'refresh-value',
        [COOKIE_NAMES.CSRF]: 'csrf-value',
      },
    } as unknown as Request;

    expect(readAccessCookie(req)).toBe('access-value');
    expect(readRefreshCookie(req)).toBe('refresh-value');
    expect(readCsrfCookie(req)).toBe('csrf-value');
  });

  it('returns undefined when cookies are missing, non-string or req.cookies is absent', () => {
    const emptyReq = { cookies: {} } as unknown as Request;
    const nonStringReq = {
      cookies: {
        [COOKIE_NAMES.ACCESS]: 123,
        [COOKIE_NAMES.REFRESH]: null,
        [COOKIE_NAMES.CSRF]: { value: 'nested' },
      },
    } as unknown as Request;
    const noCookiesReq = {} as unknown as Request;

    expect(readAccessCookie(emptyReq)).toBeUndefined();
    expect(readRefreshCookie(emptyReq)).toBeUndefined();
    expect(readCsrfCookie(emptyReq)).toBeUndefined();
    expect(readAccessCookie(nonStringReq)).toBeUndefined();
    expect(readRefreshCookie(nonStringReq)).toBeUndefined();
    expect(readCsrfCookie(nonStringReq)).toBeUndefined();
    expect(readAccessCookie(noCookiesReq)).toBeUndefined();
    expect(readRefreshCookie(noCookiesReq)).toBeUndefined();
    expect(readCsrfCookie(noCookiesReq)).toBeUndefined();
  });
});
