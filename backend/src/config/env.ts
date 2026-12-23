import { z } from 'zod';

const NODE_ENV_VALUES = ['development', 'test', 'production'] as const;
const LOG_LEVEL_VALUES = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
const EMAIL_PROVIDER_VALUES = ['console', 'resend', 'brevo'] as const;
const COOKIE_SAMESITE_VALUES = ['lax', 'strict', 'none'] as const;

function optionalNonEmptyString(val: unknown): unknown {
  if (typeof val === 'string' && val.trim() === '') {
    return undefined;
  }
  return val;
}

function intFromEnv(options: { defaultValue: number; min: number; max?: number }) {
  return z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === '') {
        return options.defaultValue;
      }
      if (typeof val === 'number') {
        return val;
      }
      if (typeof val === 'string') {
        const trimmed = val.trim();
        if (trimmed === '') {
          return options.defaultValue;
        }
        return Number(trimmed);
      }
      return Number.NaN;
    },
    (() => {
      let schema = z
        .number({ error: 'Must be an integer' })
        .int({ error: 'Must be an integer' })
        .min(options.min, { error: `Must be at least ${options.min}` });
      if (options.max !== undefined) {
        schema = schema.max(options.max, { error: `Must be at most ${options.max}` });
      }
      return schema;
    })(),
  );
}

const optionalBooleanFromEnv = z.preprocess(
  optionalNonEmptyString,
  z
    .union([z.boolean(), z.enum(['true', 'false'], { error: 'Must be "true" or "false"' })])
    .transform((val) => (typeof val === 'boolean' ? val : val === 'true'))
    .optional(),
);

const corsOriginsSchema = z.preprocess(
  (val) => {
    if (val === undefined || val === null || (typeof val === 'string' && val.trim() === '')) {
      return 'http://localhost:5173';
    }
    return val;
  },
  z
    .string({ error: 'Must be a comma-separated list of origins' })
    .transform((raw) =>
      raw
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    )
    .refine((origins) => origins.length > 0, {
      error: 'Must contain at least one origin',
    }),
);

function isAllowedProductionOrigin(origin: string): boolean {
  if (origin === '*') {
    return false;
  }
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === 'https:') {
      return true;
    }
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

const rawEnvSchema = z.object({
  NODE_ENV: z.preprocess(
    optionalNonEmptyString,
    z
      .enum(NODE_ENV_VALUES, {
        error: 'Must be one of: development, test, production',
      })
      .default('development'),
  ),
  PORT: intFromEnv({ defaultValue: 4000, min: 1, max: 65535 }),
  APP_URL: z.preprocess(
    optionalNonEmptyString,
    z.url({ error: 'Must be a valid URL' }).default('http://localhost:4000'),
  ),
  FRONTEND_URL: z.preprocess(
    optionalNonEmptyString,
    z.url({ error: 'Must be a valid URL' }).default('http://localhost:5173'),
  ),
  CORS_ORIGINS: corsOriginsSchema,
  TRUST_PROXY: intFromEnv({ defaultValue: 0, min: 0 }),
  DATABASE_URL: z
    .string({ error: 'Is required' })
    .min(1, { error: 'Is required' })
    .refine((val) => val.startsWith('postgresql://') || val.startsWith('postgres://'), {
      error: 'Must start with postgresql:// or postgres://',
    }),
  LOG_LEVEL: z.preprocess(
    optionalNonEmptyString,
    z
      .enum(LOG_LEVEL_VALUES, {
        error: 'Must be one of: fatal, error, warn, info, debug, trace, silent',
      })
      .default('info'),
  ),
  TZ: z.preprocess(optionalNonEmptyString, z.string().default('Africa/Accra')),
  JWT_ACCESS_SECRET: z
    .string({ error: 'Is required' })
    .min(32, { error: 'Must be at least 32 characters' }),
  JWT_REFRESH_SECRET: z
    .string({ error: 'Is required' })
    .min(32, { error: 'Must be at least 32 characters' }),
  ACCESS_TOKEN_TTL_MINUTES: intFromEnv({ defaultValue: 15, min: 1 }),
  REFRESH_TOKEN_TTL_DAYS: intFromEnv({ defaultValue: 7, min: 1 }),
  PASSWORD_RESET_TTL_MINUTES: intFromEnv({ defaultValue: 60, min: 5, max: 1440 }),
  INVITATION_TTL_DAYS: intFromEnv({ defaultValue: 7, min: 1, max: 30 }),
  LOGIN_MAX_FAILED_ATTEMPTS: intFromEnv({ defaultValue: 5, min: 3, max: 20 }),
  LOGIN_LOCK_MINUTES: intFromEnv({ defaultValue: 15, min: 1, max: 1440 }),
  COOKIE_DOMAIN: z.preprocess(optionalNonEmptyString, z.string().optional()),
  COOKIE_SECURE: optionalBooleanFromEnv,
  COOKIE_SAMESITE: z.preprocess(
    optionalNonEmptyString,
    z
      .enum(COOKIE_SAMESITE_VALUES, {
        error: 'Must be one of: lax, strict, none',
      })
      .default('lax'),
  ),
  RATE_LIMIT_WINDOW_MS: intFromEnv({ defaultValue: 900000, min: 1 }),
  RATE_LIMIT_MAX: intFromEnv({ defaultValue: 300, min: 1 }),
  AUTH_RATE_LIMIT_MAX: intFromEnv({ defaultValue: 10, min: 1 }),
  ARGON2_MEMORY_KIB: intFromEnv({ defaultValue: 19456, min: 1 }),
  ARGON2_TIME_COST: intFromEnv({ defaultValue: 2, min: 1 }),
  ARGON2_PARALLELISM: intFromEnv({ defaultValue: 1, min: 1 }),
  EMAIL_PROVIDER: z.preprocess(
    optionalNonEmptyString,
    z
      .enum(EMAIL_PROVIDER_VALUES, {
        error: 'Must be one of: console, resend, brevo',
      })
      .default('console'),
  ),
  EMAIL_API_KEY: z.preprocess(optionalNonEmptyString, z.string().optional()),
  EMAIL_FROM: z.preprocess(
    optionalNonEmptyString,
    z.string().default('Farm Management <no-reply@example.com>'),
  ),
  RUN_WORKER_IN_PROCESS: optionalBooleanFromEnv.transform((val) => val ?? false),
  SWAGGER_ENABLED: optionalBooleanFromEnv,
  REDIS_URL: z.preprocess(optionalNonEmptyString, z.string().optional()),
});

const envSchema = rawEnvSchema
  .transform((data) => ({
    ...data,
    COOKIE_SECURE: data.COOKIE_SECURE ?? data.NODE_ENV === 'production',
    SWAGGER_ENABLED: data.SWAGGER_ENABLED ?? data.NODE_ENV !== 'production',
  }))
  .superRefine((data, ctx) => {
    if (data.JWT_ACCESS_SECRET === data.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_REFRESH_SECRET'],
        message: 'Must differ from JWT_ACCESS_SECRET',
      });
    }

    if (data.EMAIL_PROVIDER !== 'console' && !data.EMAIL_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['EMAIL_API_KEY'],
        message: 'Is required when EMAIL_PROVIDER is not "console"',
      });
    }

    if (data.COOKIE_SAMESITE === 'none' && !data.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SAMESITE'],
        message: 'Requires COOKIE_SECURE to be true',
      });
    }

    if (data.NODE_ENV === 'production') {
      if (!data.COOKIE_SECURE) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'Must be true in production',
        });
      }

      if (data.EMAIL_PROVIDER === 'console') {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_PROVIDER'],
          message: 'Must not be "console" in production',
        });
      }

      if (!isAllowedProductionOrigin(data.FRONTEND_URL)) {
        ctx.addIssue({
          code: 'custom',
          path: ['FRONTEND_URL'],
          message: 'Must be https (or localhost) in production',
        });
      }

      if (data.ARGON2_MEMORY_KIB < 19456) {
        ctx.addIssue({
          code: 'custom',
          path: ['ARGON2_MEMORY_KIB'],
          message: 'Must be at least 19456 in production',
        });
      }

      if (data.ARGON2_TIME_COST < 2) {
        ctx.addIssue({
          code: 'custom',
          path: ['ARGON2_TIME_COST'],
          message: 'Must be at least 2 in production',
        });
      }

      if (data.CORS_ORIGINS.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'Must not contain "*" in production',
        });
      } else if (data.CORS_ORIGINS.some((origin) => !isAllowedProductionOrigin(origin))) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'Must only contain https origins (or localhost) in production',
        });
      }

      if (data.JWT_ACCESS_SECRET.toLowerCase().includes('change-me')) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_ACCESS_SECRET'],
          message: 'Must not contain placeholder "change-me" in production',
        });
      }

      if (data.JWT_REFRESH_SECRET.toLowerCase().includes('change-me')) {
        ctx.addIssue({
          code: 'custom',
          path: ['JWT_REFRESH_SECRET'],
          message: 'Must not contain placeholder "change-me" in production',
        });
      }

      if (data.EMAIL_API_KEY?.toLowerCase().includes('change-me')) {
        ctx.addIssue({
          code: 'custom',
          path: ['EMAIL_API_KEY'],
          message: 'Must not contain placeholder "change-me" in production',
        });
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function parseEnv(source: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(source);

  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join('.') : 'ENV';
        return `- ${key}: ${issue.message}`;
      })
      .join('\n');

    throw new Error(`Invalid environment configuration:\n${details}`);
  }

  return result.data;
}

export function getEnv(): Env {
  if (cachedEnv === null) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
