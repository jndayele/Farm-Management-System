import { afterEach, describe, expect, it } from 'vitest';
import { getEnv, parseEnv, resetEnvCache } from '../../../src/config/env.js';

const VALID_MINIMAL_ENV: NodeJS.ProcessEnv = {
  DATABASE_URL: 'postgresql://farm:farm@localhost:5432/farm_dev',
  JWT_ACCESS_SECRET: 'super-secret-access-token-key-at-least-32-chars',
  JWT_REFRESH_SECRET: 'super-secret-refresh-token-key-at-least-32-chars',
};

describe('env configuration', () => {
  afterEach(() => {
    resetEnvCache();
  });

  it('parses a valid minimal environment with expected defaults', () => {
    const env = parseEnv(VALID_MINIMAL_ENV);

    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.APP_URL).toBe('http://localhost:4000');
    expect(env.FRONTEND_URL).toBe('http://localhost:5173');
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173']);
    expect(env.TRUST_PROXY).toBe(0);
    expect(env.DATABASE_URL).toBe(VALID_MINIMAL_ENV.DATABASE_URL);
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.TZ).toBe('Africa/Accra');
    expect(env.ACCESS_TOKEN_TTL_MINUTES).toBe(15);
    expect(env.REFRESH_TOKEN_TTL_DAYS).toBe(7);
    expect(env.PASSWORD_RESET_TTL_MINUTES).toBe(60);
    expect(env.INVITATION_TTL_DAYS).toBe(7);
    expect(env.LOGIN_MAX_FAILED_ATTEMPTS).toBe(5);
    expect(env.LOGIN_LOCK_MINUTES).toBe(15);
    expect(env.COOKIE_DOMAIN).toBeUndefined();
    expect(env.COOKIE_SECURE).toBe(false);
    expect(env.COOKIE_SAMESITE).toBe('lax');
    expect(env.RATE_LIMIT_WINDOW_MS).toBe(900000);
    expect(env.RATE_LIMIT_MAX).toBe(300);
    expect(env.AUTH_RATE_LIMIT_MAX).toBe(10);
    expect(env.ARGON2_MEMORY_KIB).toBe(19456);
    expect(env.ARGON2_TIME_COST).toBe(2);
    expect(env.ARGON2_PARALLELISM).toBe(1);
    expect(env.EMAIL_PROVIDER).toBe('console');
    expect(env.EMAIL_API_KEY).toBeUndefined();
    expect(env.EMAIL_FROM).toBe('Farm Management <no-reply@example.com>');
    expect(env.RUN_WORKER_IN_PROCESS).toBe(false);
    expect(env.SWAGGER_ENABLED).toBe(true);
    expect(env.REDIS_URL).toBeUndefined();
  });

  it('coerces PORT and parses boolean strings accurately', () => {
    const env = parseEnv({
      ...VALID_MINIMAL_ENV,
      PORT: '8080',
      TRUST_PROXY: '2',
      COOKIE_SECURE: 'true',
      RUN_WORKER_IN_PROCESS: 'true',
      SWAGGER_ENABLED: 'false',
    });

    expect(env.PORT).toBe(8080);
    expect(env.TRUST_PROXY).toBe(2);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.RUN_WORKER_IN_PROCESS).toBe(true);
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('rejects invalid boolean and numeric values', () => {
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        PORT: 'not-a-number',
        RUN_WORKER_IN_PROCESS: 'yes',
      }),
    ).toThrow(/PORT[\s\S]*RUN_WORKER_IN_PROCESS/);
  });

  it('splits and trims CORS_ORIGINS into an array', () => {
    const env = parseEnv({
      ...VALID_MINIMAL_ENV,
      CORS_ORIGINS: ' https://app.example.com , http://localhost:5173 , ',
    });

    expect(env.CORS_ORIGINS).toEqual(['https://app.example.com', 'http://localhost:5173']);
  });

  it('fails when DATABASE_URL is missing', () => {
    expect(() =>
      parseEnv({
        JWT_ACCESS_SECRET: VALID_MINIMAL_ENV.JWT_ACCESS_SECRET,
        JWT_REFRESH_SECRET: VALID_MINIMAL_ENV.JWT_REFRESH_SECRET,
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('fails when DATABASE_URL has an invalid scheme', () => {
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        DATABASE_URL: 'mysql://farm:farm@localhost:3306/farm_dev',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('accepts postgres:// scheme for DATABASE_URL', () => {
    const env = parseEnv({
      ...VALID_MINIMAL_ENV,
      DATABASE_URL: 'postgres://farm:farm@localhost:5432/farm_dev',
    });
    expect(env.DATABASE_URL).toBe('postgres://farm:farm@localhost:5432/farm_dev');
  });

  it('fails when a JWT secret is shorter than 32 characters', () => {
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        JWT_ACCESS_SECRET: 'too-short-secret',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('fails when JWT_ACCESS_SECRET and JWT_REFRESH_SECRET are identical', () => {
    const sameSecret = 'identical-secret-value-at-least-32-characters-long';
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        JWT_ACCESS_SECRET: sameSecret,
        JWT_REFRESH_SECRET: sameSecret,
      }),
    ).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('fails when EMAIL_PROVIDER is not console and EMAIL_API_KEY is missing', () => {
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        EMAIL_PROVIDER: 'resend',
      }),
    ).toThrow(/EMAIL_API_KEY/);

    const validWithKey = parseEnv({
      ...VALID_MINIMAL_ENV,
      EMAIL_PROVIDER: 'brevo',
      EMAIL_API_KEY: 'live-brevo-api-key-value',
    });
    expect(validWithKey.EMAIL_PROVIDER).toBe('brevo');
    expect(validWithKey.EMAIL_API_KEY).toBe('live-brevo-api-key-value');
  });

  it('derives COOKIE_SECURE and SWAGGER_ENABLED defaults per NODE_ENV', () => {
    const devEnv = parseEnv({ ...VALID_MINIMAL_ENV, NODE_ENV: 'development' });
    expect(devEnv.COOKIE_SECURE).toBe(false);
    expect(devEnv.SWAGGER_ENABLED).toBe(true);

    const testEnv = parseEnv({ ...VALID_MINIMAL_ENV, NODE_ENV: 'test' });
    expect(testEnv.COOKIE_SECURE).toBe(false);
    expect(testEnv.SWAGGER_ENABLED).toBe(true);

    const prodEnv = parseEnv({
      ...VALID_MINIMAL_ENV,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://farm.example.com',
      EMAIL_PROVIDER: 'resend',
      EMAIL_API_KEY: 'test-email-api-key',
    });
    expect(prodEnv.COOKIE_SECURE).toBe(true);
    expect(prodEnv.SWAGGER_ENABLED).toBe(false);
  });

  it('validates ranges for login, lockout, password reset, and invitation settings', () => {
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, LOGIN_MAX_FAILED_ATTEMPTS: '2' })).toThrow(
      /LOGIN_MAX_FAILED_ATTEMPTS/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, LOGIN_MAX_FAILED_ATTEMPTS: '21' })).toThrow(
      /LOGIN_MAX_FAILED_ATTEMPTS/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, LOGIN_LOCK_MINUTES: '0' })).toThrow(
      /LOGIN_LOCK_MINUTES/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, LOGIN_LOCK_MINUTES: '1441' })).toThrow(
      /LOGIN_LOCK_MINUTES/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, PASSWORD_RESET_TTL_MINUTES: '4' })).toThrow(
      /PASSWORD_RESET_TTL_MINUTES/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, PASSWORD_RESET_TTL_MINUTES: '1441' })).toThrow(
      /PASSWORD_RESET_TTL_MINUTES/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, INVITATION_TTL_DAYS: '0' })).toThrow(
      /INVITATION_TTL_DAYS/,
    );
    expect(() => parseEnv({ ...VALID_MINIMAL_ENV, INVITATION_TTL_DAYS: '31' })).toThrow(
      /INVITATION_TTL_DAYS/,
    );

    const validBoundaries = parseEnv({
      ...VALID_MINIMAL_ENV,
      LOGIN_MAX_FAILED_ATTEMPTS: '3',
      LOGIN_LOCK_MINUTES: '1',
      PASSWORD_RESET_TTL_MINUTES: '5',
      INVITATION_TTL_DAYS: '1',
    });
    expect(validBoundaries.LOGIN_MAX_FAILED_ATTEMPTS).toBe(3);
    expect(validBoundaries.LOGIN_LOCK_MINUTES).toBe(1);
    expect(validBoundaries.PASSWORD_RESET_TTL_MINUTES).toBe(5);
    expect(validBoundaries.INVITATION_TTL_DAYS).toBe(1);
  });

  it('requires COOKIE_SECURE when COOKIE_SAMESITE is "none" in any environment', () => {
    expect(() =>
      parseEnv({
        ...VALID_MINIMAL_ENV,
        NODE_ENV: 'development',
        COOKIE_SAMESITE: 'none',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SAMESITE/);

    const secureSameSiteNone = parseEnv({
      ...VALID_MINIMAL_ENV,
      NODE_ENV: 'development',
      COOKIE_SAMESITE: 'none',
      COOKIE_SECURE: 'true',
    });
    expect(secureSameSiteNone.COOKIE_SAMESITE).toBe('none');
    expect(secureSameSiteNone.COOKIE_SECURE).toBe(true);
  });

  describe('production rules', () => {
    const VALID_PROD_ENV: NodeJS.ProcessEnv = {
      ...VALID_MINIMAL_ENV,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://app.farm.example.com,http://localhost:5173',
      EMAIL_PROVIDER: 'resend',
      EMAIL_API_KEY: 'test-email-api-key',
    };

    it('accepts valid production configuration with https and localhost origins', () => {
      const env = parseEnv(VALID_PROD_ENV);
      expect(env.NODE_ENV).toBe('production');
      expect(env.COOKIE_SECURE).toBe(true);
    });

    it('fails in production when COOKIE_SECURE is false', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          COOKIE_SECURE: 'false',
        }),
      ).toThrow(/COOKIE_SECURE/);
    });

    it('fails in production when CORS_ORIGINS contains wildcard "*"', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          CORS_ORIGINS: '*',
        }),
      ).toThrow(/CORS_ORIGINS/);
    });

    it('fails in production when CORS_ORIGINS contains a non-localhost http origin', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          CORS_ORIGINS: 'http://farm.example.com',
        }),
      ).toThrow(/CORS_ORIGINS/);
    });

    it('fails in production when secrets contain "change-me"', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          JWT_ACCESS_SECRET: 'change-me-access-secret-key-at-least-32-chars',
        }),
      ).toThrow(/JWT_ACCESS_SECRET/);

      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          JWT_REFRESH_SECRET: 'change-me-refresh-secret-key-at-least-32-chars',
        }),
      ).toThrow(/JWT_REFRESH_SECRET/);
    });

    it('fails in production when EMAIL_PROVIDER is "console"', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          EMAIL_PROVIDER: 'console',
        }),
      ).toThrow(/EMAIL_PROVIDER/);
    });

    it('fails in production when FRONTEND_URL is http and not localhost', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          FRONTEND_URL: 'http://farm.example.com',
        }),
      ).toThrow(/FRONTEND_URL/);

      const localhostFrontend = parseEnv({
        ...VALID_PROD_ENV,
        FRONTEND_URL: 'http://localhost:5173',
      });
      expect(localhostFrontend.FRONTEND_URL).toBe('http://localhost:5173');

      const httpsFrontend = parseEnv({
        ...VALID_PROD_ENV,
        FRONTEND_URL: 'https://farm.example.com',
      });
      expect(httpsFrontend.FRONTEND_URL).toBe('https://farm.example.com');
    });

    it('fails in production when Argon2 settings are weaker than required', () => {
      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          ARGON2_MEMORY_KIB: '4096',
        }),
      ).toThrow(/ARGON2_MEMORY_KIB/);

      expect(() =>
        parseEnv({
          ...VALID_PROD_ENV,
          ARGON2_TIME_COST: '1',
        }),
      ).toThrow(/ARGON2_TIME_COST/);
    });

    it('reports new rule violations by variable name without echoing values', () => {
      const insecureFrontend = 'http://insecure-frontend.example.com';
      let errorMessage = '';
      try {
        parseEnv({
          ...VALID_PROD_ENV,
          EMAIL_PROVIDER: 'console',
          FRONTEND_URL: insecureFrontend,
          ARGON2_MEMORY_KIB: '1024',
          ARGON2_TIME_COST: '1',
        });
      } catch (error) {
        errorMessage = error instanceof Error ? error.message : String(error);
      }

      expect(errorMessage).toContain('EMAIL_PROVIDER');
      expect(errorMessage).toContain('FRONTEND_URL');
      expect(errorMessage).toContain('ARGON2_MEMORY_KIB');
      expect(errorMessage).toContain('ARGON2_TIME_COST');
      expect(errorMessage).not.toContain(insecureFrontend);
    });
  });

  it('lists invalid variable names in errors but never leaks secret values', () => {
    const shortAccessSecret = 'LEAK_CHECK_SHORT_ACCESS_SECRET';
    const leakedDbUrl = 'mysql://admin:SUPER_SECRET_DB_PASS@db.internal/prod';
    const shortRefreshSecret = 'LEAK_CHECK_SHORT_REFRESH';

    let errorMessage = '';
    try {
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: leakedDbUrl,
        JWT_ACCESS_SECRET: shortAccessSecret,
        JWT_REFRESH_SECRET: shortRefreshSecret,
      });
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }

    expect(errorMessage).toContain('DATABASE_URL');
    expect(errorMessage).toContain('JWT_ACCESS_SECRET');
    expect(errorMessage).toContain('JWT_REFRESH_SECRET');

    expect(errorMessage).not.toContain(shortAccessSecret);
    expect(errorMessage).not.toContain('SUPER_SECRET_DB_PASS');
    expect(errorMessage).not.toContain(leakedDbUrl);
    expect(errorMessage).not.toContain(shortRefreshSecret);
  });

  it('caches parsed env in getEnv and clears cache with resetEnvCache', () => {
    const originalPort = process.env.PORT;
    try {
      process.env.PORT = '4100';
      resetEnvCache();
      const first = getEnv();
      expect(first.PORT).toBe(4100);

      process.env.PORT = '4200';
      const cached = getEnv();
      expect(cached).toBe(first);
      expect(cached.PORT).toBe(4100);

      resetEnvCache();
      const refreshed = getEnv();
      expect(refreshed.PORT).toBe(4200);
    } finally {
      if (originalPort === undefined) {
        delete process.env.PORT;
      } else {
        process.env.PORT = originalPort;
      }
      resetEnvCache();
    }
  });
});
