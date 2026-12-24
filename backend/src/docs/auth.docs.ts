import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { API_PREFIX } from '../constants/app.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { PERMISSIONS } from '../constants/permissions.js';
import { ErrorResponseSchema, standardErrorResponses, successResponseSchema } from './common.js';
import { openApiRegistry, registerRoute } from './registry.js';

const userRoleValues = Object.values(UserRole) as [UserRole, ...UserRole[]];

export const PublicUserSchema = openApiRegistry.register(
  'PublicUser',
  z
    .object({
      id: z.uuid(),
      email: z.email(),
      firstName: z.string(),
      lastName: z.string(),
      phone: z.string().nullable(),
      role: z.enum(userRoleValues),
      isActive: z.boolean(),
      emailNotificationsEnabled: z.boolean(),
      lastLoginAt: z.iso.datetime().nullable(),
      createdAt: z.iso.datetime(),
    })
    .openapi('PublicUser'),
);

export const PublicFarmSchema = openApiRegistry.register(
  'PublicFarm',
  z
    .object({
      id: z.uuid(),
      name: z.string(),
      description: z.string().nullable(),
      address: z.string().nullable(),
      region: z.string().nullable(),
      district: z.string().nullable(),
      phone: z.string().nullable(),
      email: z.string().nullable(),
      currency: z.string(),
      timezone: z.string(),
    })
    .openapi('PublicFarm'),
);

const RegisterRequestSchema = openApiRegistry.register(
  'RegisterRequest',
  z
    .object({
      farmName: z.string().min(1).max(80),
      firstName: z.string().min(1).max(80),
      lastName: z.string().min(1).max(80),
      email: z.email().max(254),
      phone: z.string().min(1).max(30).optional(),
      region: z.string().min(1).max(80).optional(),
      district: z.string().min(1).max(80).optional(),
      password: z.string().min(10).max(128),
    })
    .strict()
    .openapi('RegisterRequest'),
);

const LoginRequestSchema = openApiRegistry.register(
  'LoginRequest',
  z
    .object({
      email: z.email().max(254),
      password: z.string().min(1).max(128),
    })
    .strict()
    .openapi('LoginRequest'),
);

const AuthSessionDataSchema = z.object({
  user: PublicUserSchema,
  farm: PublicFarmSchema,
  csrfToken: z.string(),
});

const MeDataSchema = z.object({
  user: PublicUserSchema,
  farm: PublicFarmSchema,
  permissions: z.array(z.enum(PERMISSIONS)),
  csrfToken: z.string(),
});

const exampleUser = {
  id: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a10',
  email: 'ama@accrafarms.example',
  firstName: 'Ama',
  lastName: 'Mensah',
  phone: '+233201234567',
  role: 'OWNER' as const,
  isActive: true,
  emailNotificationsEnabled: true,
  lastLoginAt: '2026-12-24T08:00:00.000Z',
  createdAt: '2026-12-24T07:55:00.000Z',
};

const exampleFarm = {
  id: '018f5c72-6c7a-7c33-9f2c-1d9a2c4f8a00',
  name: 'Accra Valley Farm',
  description: null,
  address: null,
  region: 'Greater Accra',
  district: 'Ga East',
  phone: '+233201234567',
  email: null,
  currency: 'GHS',
  timezone: 'Africa/Accra',
};

const exampleCsrfToken = 'c3JjLWRvY3MtZXhhbXBsZS1jc3JmLXRva2VuLTMydjE';

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/register`,
  tags: ['Auth'],
  summary: 'Register a new farm and owner account',
  description:
    'Atomically creates a new farm, its `OWNER` user, default expense categories (8), sample vaccination templates (2), and a `FARM_REGISTERED` audit entry. Email is normalized to lowercase. Passwords must be 10–128 characters, contain at least one letter and one digit, not be a common password, and not match the user email or names. On success, sets `fms_access` (HttpOnly, Path=/), `fms_refresh` (HttpOnly, Path=/api/v1/auth), and `fms_csrf` (readable by JavaScript, Path=/) cookies with configured `SameSite`, `Secure`, and optional `Domain` attributes, and returns `{ user, farm, csrfToken }` (tokens are never returned in JSON). Rate limited per IP.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: RegisterRequestSchema,
          example: {
            farmName: 'Accra Valley Farm',
            firstName: 'Ama',
            lastName: 'Mensah',
            email: 'ama@accrafarms.example',
            phone: '+233201234567',
            region: 'Greater Accra',
            district: 'Ga East',
            password: 'SavannaHarvest2026!',
          },
        },
      },
    },
  },
  responses: {
    201: {
      description: 'Farm and owner created; session cookies issued',
      headers: {
        'Set-Cookie': {
          description:
            'Sets `fms_access` (HttpOnly; Path=/), `fms_refresh` (HttpOnly; Path=/api/v1/auth), and `fms_csrf` (Path=/).',
          schema: { type: 'string' },
        },
      },
      content: {
        'application/json': {
          schema: successResponseSchema(AuthSessionDataSchema),
          example: {
            success: true,
            data: {
              user: { ...exampleUser, lastLoginAt: null },
              farm: exampleFarm,
              csrfToken: exampleCsrfToken,
            },
          },
        },
      },
    },
    400: standardErrorResponses[400],
    409: {
      description: 'An account with this email already exists',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.CONFLICT,
              message: 'An account with this email already exists',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    422: standardErrorResponses[422],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/login`,
  tags: ['Auth'],
  summary: 'Log in with email and password',
  description:
    'Authenticates a user by email (case-insensitive) and password. Unknown email, inactive account, and wrong password all return an identical generic `401` (`"Invalid email or password"`). After `LOGIN_MAX_FAILED_ATTEMPTS` consecutive failed password attempts (default: `5`), the account is locked for `LOGIN_LOCK_MINUTES` minutes (default: `15`); while locked, login returns `429` (`"Too many failed attempts. Try again later."`) without verifying the password. A successful login resets the failure counter, clears `lockedUntil`, updates `lastLoginAt`, upgrades weak Argon2 hashes if needed, creates a new refresh token family, sets `fms_access`, `fms_refresh`, and `fms_csrf` cookies, and returns `{ user, farm, csrfToken }`. Rate limited per IP.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: LoginRequestSchema,
          example: {
            email: 'ama@accrafarms.example',
            password: 'SavannaHarvest2026!',
          },
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Authenticated; session cookies issued',
      headers: {
        'Set-Cookie': {
          description:
            'Sets `fms_access` (HttpOnly; Path=/), `fms_refresh` (HttpOnly; Path=/api/v1/auth), and `fms_csrf` (Path=/).',
          schema: { type: 'string' },
        },
      },
      content: {
        'application/json': {
          schema: successResponseSchema(AuthSessionDataSchema),
          example: {
            success: true,
            data: {
              user: exampleUser,
              farm: exampleFarm,
              csrfToken: exampleCsrfToken,
            },
          },
        },
      },
    },
    400: standardErrorResponses[400],
    401: {
      description: 'Invalid credentials or inactive account (generic message)',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.UNAUTHORIZED,
              message: 'Invalid email or password',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    422: standardErrorResponses[422],
    429: {
      description: 'Account temporarily locked after repeated failures or IP rate limit exceeded',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.RATE_LIMITED,
              message: 'Too many failed attempts. Try again later.',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'get',
  path: `${API_PREFIX}/auth/me`,
  tags: ['Auth'],
  summary: 'Get the currently authenticated user',
  description:
    'Returns the authenticated user, their farm, the effective permission list for their role, and the current CSRF token (`fms_csrf` cookie value). If the `fms_csrf` cookie is missing, a new CSRF token is generated and set in the response cookie.',
  security: [{ cookieAuth: [] }],
  responses: {
    200: {
      description: 'Current user profile, farm, permissions, and CSRF token',
      content: {
        'application/json': {
          schema: successResponseSchema(MeDataSchema),
          example: {
            success: true,
            data: {
              user: exampleUser,
              farm: exampleFarm,
              permissions: ['farm:read', 'farm:update', 'inventory:read'],
              csrfToken: exampleCsrfToken,
            },
          },
        },
      },
    },
    401: standardErrorResponses[401],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/logout`,
  tags: ['Auth'],
  summary: 'Log out and revoke the current refresh token family',
  description:
    'Public endpoint that tolerates a missing session (global `originCheck` still applies). If the `fms_refresh` cookie is present and matches a token family, revokes the entire family and records a `LOGOUT` audit entry. Always clears `fms_access`, `fms_refresh`, and `fms_csrf` cookies and responds `204 No Content`. Note that any previously issued access token remains valid until its short TTL expires. Rate limited per IP.',
  responses: {
    204: {
      description: 'Logged out; auth cookies cleared',
      headers: {
        'Set-Cookie': {
          description: 'Clears `fms_access`, `fms_refresh`, and `fms_csrf` cookies.',
          schema: { type: 'string' },
        },
      },
    },
    403: standardErrorResponses[403],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

const ChangePasswordRequestSchema = openApiRegistry.register(
  'ChangePasswordRequest',
  z
    .object({
      currentPassword: z.string().min(1).max(128),
      newPassword: z.string().min(10).max(128),
    })
    .strict()
    .openapi('ChangePasswordRequest'),
);

const MessageDataSchema = z.object({
  message: z.string(),
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/refresh`,
  tags: ['Auth'],
  summary: 'Rotate the refresh token and issue a new access token',
  description:
    'Requires the `fms_refresh` HTTP-only cookie and the double-submit `X-CSRF-Token` header matching `fms_csrf` (does not require `fms_access`). Body must be empty or `{}`. Rotates the refresh token within the same family, checks reuse detection (with a 10-second grace window for concurrent refreshes; replay after grace revokes the entire family and records `TOKEN_REUSE_DETECTED`), re-reads user `role` and `isActive` from the database, sets new `fms_access`, `fms_refresh`, and `fms_csrf` cookies, records `TOKEN_REFRESHED`, and returns `{ user, farm, csrfToken }`. On any failure, clears all auth cookies and returns generic `401` (`"Invalid or expired session"`). Rate limited per IP.',
  security: [{ csrfToken: [] }],
  request: {
    body: {
      required: false,
      content: {
        'application/json': {
          schema: z.object({}).strict(),
          example: {},
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Session rotated; new auth cookies issued',
      headers: {
        'Set-Cookie': {
          description:
            'Sets rotated `fms_access` (HttpOnly; Path=/), `fms_refresh` (HttpOnly; Path=/api/v1/auth), and `fms_csrf` (Path=/).',
          schema: { type: 'string' },
        },
      },
      content: {
        'application/json': {
          schema: successResponseSchema(AuthSessionDataSchema),
          example: {
            success: true,
            data: {
              user: exampleUser,
              farm: exampleFarm,
              csrfToken: exampleCsrfToken,
            },
          },
        },
      },
    },
    401: {
      description: 'Missing, invalid, expired, revoked, or reused refresh cookie (cookies cleared)',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.UNAUTHORIZED,
              message: 'Invalid or expired session',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    403: standardErrorResponses[403],
    422: standardErrorResponses[422],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/logout-all`,
  tags: ['Auth'],
  summary: 'Log out from all devices and revoke all refresh token families',
  description:
    'Requires a valid `fms_access` cookie and `X-CSRF-Token` header. Revokes every active refresh token for the authenticated user across all sessions, clears all auth cookies, records a `LOGOUT_ALL` audit entry, and responds `204 No Content`.',
  security: [{ cookieAuth: [], csrfToken: [] }],
  responses: {
    204: {
      description: 'All sessions revoked; auth cookies cleared',
      headers: {
        'Set-Cookie': {
          description: 'Clears `fms_access`, `fms_refresh`, and `fms_csrf` cookies.',
          schema: { type: 'string' },
        },
      },
    },
    401: standardErrorResponses[401],
    403: standardErrorResponses[403],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/change-password`,
  tags: ['Auth'],
  summary: 'Change the authenticated user password',
  description:
    'Requires a valid `fms_access` cookie and `X-CSRF-Token` header. Verifies `currentPassword` (wrong value returns `422` on path `currentPassword` so clients do not treat it as an expired session), validates `newPassword` against policy and ensures it differs from `currentPassword`, updates `passwordHash` and `passwordChangedAt`, resets lockout counters, records `PASSWORD_CHANGED` in the same transaction, revokes all OTHER refresh token families while keeping the current session active, and sends a non-blocking password-changed notice email. Rate limited per IP.',
  security: [{ cookieAuth: [], csrfToken: [] }],
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: ChangePasswordRequestSchema,
          example: {
            currentPassword: 'SavannaHarvest2026!',
            newPassword: 'GoldenCocoaSeason2027!',
          },
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Password changed successfully',
      content: {
        'application/json': {
          schema: successResponseSchema(MessageDataSchema),
          example: {
            success: true,
            data: {
              message: 'Password changed',
            },
          },
        },
      },
    },
    400: standardErrorResponses[400],
    401: standardErrorResponses[401],
    403: standardErrorResponses[403],
    422: {
      description: 'Incorrect current password or unacceptable new password',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.VALIDATION_ERROR,
              message: 'Current password is incorrect',
              details: [{ path: 'currentPassword', message: 'Current password is incorrect' }],
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

const ForgotPasswordRequestSchema = openApiRegistry.register(
  'ForgotPasswordRequest',
  z
    .object({
      email: z.email().max(254),
    })
    .strict()
    .openapi('ForgotPasswordRequest'),
);

const ResetPasswordRequestSchema = openApiRegistry.register(
  'ResetPasswordRequest',
  z
    .object({
      token: z
        .string()
        .min(20)
        .max(200)
        .regex(/^[A-Za-z0-9_-]+$/),
      newPassword: z.string().min(10).max(128),
    })
    .strict()
    .openapi('ResetPasswordRequest'),
);

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/forgot-password`,
  tags: ['Auth'],
  summary: 'Request a password reset email',
  description:
    'Public endpoint that always responds `202 Accepted` with the identical generic message (`"If an account exists for that email, a reset link has been sent."`) whether the email exists, is inactive, or is within the 60-second per-user cooldown (so account existence is never revealed). When an active user exists outside cooldown, that user older unused unexpired tokens are deleted, a new token is generated and stored only as its SHA-256 hash with expiry `PASSWORD_RESET_TTL_MINUTES`, `PASSWORD_RESET_REQUESTED` is audited, and the reset email is dispatched without blocking the response. The reset token, link, and user details are never returned in the response. Rate limited per IP.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: ForgotPasswordRequestSchema,
          example: {
            email: 'ama@accrafarms.example',
          },
        },
      },
    },
  },
  responses: {
    202: {
      description:
        'Generic acknowledgement (identical for known, unknown, inactive, or throttled emails)',
      content: {
        'application/json': {
          schema: successResponseSchema(MessageDataSchema),
          example: {
            success: true,
            data: {
              message: 'If an account exists for that email, a reset link has been sent.',
            },
          },
        },
      },
    },
    400: standardErrorResponses[400],
    422: standardErrorResponses[422],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});

registerRoute({
  method: 'post',
  path: `${API_PREFIX}/auth/reset-password`,
  tags: ['Auth'],
  summary: 'Reset a password using a single-use reset token',
  description:
    'Public endpoint. Looks up the token by its SHA-256 hash. Every invalid token state (unknown, expired, already used, or inactive user) returns the identical generic `400 Bad Request` (`"Invalid or expired reset link"`), so callers cannot distinguish why the link failed. The token is single-use: once consumed, a second attempt with the same token returns `400`. `newPassword` must pass password policy; policy violations return `422` only after the token is verified valid and do NOT consume the token. On success, in a single transaction, the token is claimed (`usedAt`), `passwordHash` and `passwordChangedAt` are updated, lockout counters (`failedLoginAttempts`, `lockedUntil`) are reset, the user other reset tokens are deleted, all active refresh tokens are revoked, and `PASSWORD_RESET_COMPLETED` is audited. A password-changed notice email is sent without blocking. The response does not log the user in or set cookies. Rate limited per IP.',
  request: {
    body: {
      required: true,
      content: {
        'application/json': {
          schema: ResetPasswordRequestSchema,
          example: {
            token: 'example_single_use_reset_token_value_12345',
            newPassword: 'GoldenCocoaSeason2027!',
          },
        },
      },
    },
  },
  responses: {
    200: {
      description: 'Password reset succeeded; user must log in with the new password',
      content: {
        'application/json': {
          schema: successResponseSchema(MessageDataSchema),
          example: {
            success: true,
            data: {
              message: 'Password has been reset. Please log in.',
            },
          },
        },
      },
    },
    400: {
      description: 'Unknown, expired, already-used reset token or inactive user (generic message)',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.BAD_REQUEST,
              message: 'Invalid or expired reset link',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    422: standardErrorResponses[422],
    429: standardErrorResponses[429],
    500: standardErrorResponses[500],
  },
});
