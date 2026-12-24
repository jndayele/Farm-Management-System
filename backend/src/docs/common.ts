import type { ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { COOKIE_NAMES } from '../constants/auth.js';
import { ERROR_CODES, type ErrorCode } from '../constants/errorCodes.js';
import { openApiRegistry } from './registry.js';

openApiRegistry.registerComponent('securitySchemes', 'cookieAuth', {
  type: 'apiKey',
  in: 'cookie',
  name: COOKIE_NAMES.ACCESS,
  description: 'HTTP-only access token cookie issued on login.',
});

openApiRegistry.registerComponent('securitySchemes', 'csrfToken', {
  type: 'apiKey',
  in: 'header',
  name: 'X-CSRF-Token',
  description:
    'Double-submit CSRF token matching the fms_csrf cookie. Required on unsafe methods (POST, PUT, PATCH, DELETE) on authenticated route groups; safe methods do not require it.',
});

const errorCodeValues = Object.values(ERROR_CODES) as [ErrorCode, ...ErrorCode[]];

export const ErrorDetailSchema = z
  .object({
    path: z.string().optional(),
    message: z.string(),
  })
  .openapi('ErrorDetail');

export const ErrorResponseSchema = openApiRegistry.register(
  'ErrorResponse',
  z
    .object({
      success: z.literal(false),
      error: z.object({
        code: z.enum(errorCodeValues),
        message: z.string(),
        details: z.array(ErrorDetailSchema).optional(),
        requestId: z.string(),
      }),
    })
    .openapi('ErrorResponse'),
);

export const PaginationMetaSchema = openApiRegistry.register(
  'PaginationMeta',
  z
    .object({
      page: z.number().int().min(1),
      limit: z.number().int().min(1),
      total: z.number().int().min(0),
      totalPages: z.number().int().min(0),
      hasNext: z.boolean(),
      hasPrev: z.boolean(),
    })
    .openapi('PaginationMeta'),
);

export function successResponseSchema<T extends z.ZodType>(
  dataSchema: T,
  options: { paginated: true },
): z.ZodObject<{
  success: z.ZodLiteral<true>;
  data: T;
  meta: typeof PaginationMetaSchema;
}>;
export function successResponseSchema<T extends z.ZodType>(
  dataSchema: T,
  options?: { paginated?: false },
): z.ZodObject<{
  success: z.ZodLiteral<true>;
  data: T;
}>;
export function successResponseSchema<T extends z.ZodType>(
  dataSchema: T,
  options?: { paginated?: boolean },
) {
  if (options?.paginated) {
    return z.object({
      success: z.literal(true),
      data: dataSchema,
      meta: PaginationMetaSchema,
    });
  }

  return z.object({
    success: z.literal(true),
    data: dataSchema,
  });
}

function buildErrorResponseConfig(params: {
  description: string;
  code: ErrorCode;
  message: string;
  details?: Array<{ path?: string; message: string }>;
}): ResponseConfig {
  return {
    description: params.description,
    content: {
      'application/json': {
        schema: ErrorResponseSchema,
        example: {
          success: false,
          error: {
            code: params.code,
            message: params.message,
            ...(params.details ? { details: params.details } : {}),
            requestId: '550e8400-e29b-41d4-a716-446655440000',
          },
        },
      },
    },
  };
}

export const standardErrorResponses: Record<
  400 | 401 | 403 | 404 | 409 | 422 | 429 | 500,
  ResponseConfig
> = {
  400: buildErrorResponseConfig({
    description: 'Bad request or malformed JSON payload',
    code: ERROR_CODES.BAD_REQUEST,
    message: 'Malformed JSON',
  }),
  401: buildErrorResponseConfig({
    description: 'Authentication required or token invalid',
    code: ERROR_CODES.UNAUTHORIZED,
    message: 'Unauthorized',
  }),
  403: buildErrorResponseConfig({
    description: 'Authenticated user lacks permission for this action',
    code: ERROR_CODES.FORBIDDEN,
    message: 'Forbidden',
  }),
  404: buildErrorResponseConfig({
    description: 'Requested route or resource was not found',
    code: ERROR_CODES.NOT_FOUND,
    message: 'Resource not found',
  }),
  409: buildErrorResponseConfig({
    description: 'Conflict with existing resource state',
    code: ERROR_CODES.CONFLICT,
    message: 'Resource already exists',
  }),
  422: buildErrorResponseConfig({
    description: 'Request validation failed',
    code: ERROR_CODES.VALIDATION_ERROR,
    message: 'Validation failed',
    details: [{ path: 'body.name', message: 'Required' }],
  }),
  429: buildErrorResponseConfig({
    description: 'Rate limit exceeded',
    code: ERROR_CODES.RATE_LIMITED,
    message: 'Too many requests',
  }),
  500: buildErrorResponseConfig({
    description: 'Unexpected internal server error',
    code: ERROR_CODES.INTERNAL_ERROR,
    message: 'Something went wrong',
  }),
};
