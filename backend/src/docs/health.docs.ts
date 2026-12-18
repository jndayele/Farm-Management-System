import { z } from 'zod';
import { API_PREFIX, APP_NAME } from '../constants/app.js';
import { ERROR_CODES } from '../constants/errorCodes.js';
import { ErrorResponseSchema, standardErrorResponses, successResponseSchema } from './common.js';
import { registerRoute } from './registry.js';

const LivenessDataSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number().int().min(0),
});

const ReadinessDataSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    database: z.object({
      ok: z.boolean(),
      latencyMs: z.number().min(0),
    }),
  }),
});

const ApiRootDataSchema = z.object({
  name: z.string(),
  version: z.string(),
  status: z.literal('ok'),
  timestamp: z.string(),
});

registerRoute({
  method: 'get',
  path: '/health',
  tags: ['System'],
  summary: 'Liveness probe',
  description: 'Returns 200 OK while the Node.js process is alive without hitting the database.',
  responses: {
    200: {
      description: 'Service process is alive',
      content: {
        'application/json': {
          schema: successResponseSchema(LivenessDataSchema),
          example: {
            success: true,
            data: {
              status: 'ok',
              uptimeSeconds: 120,
            },
          },
        },
      },
    },
    ...standardErrorResponses,
  },
});

registerRoute({
  method: 'get',
  path: '/ready',
  tags: ['System'],
  summary: 'Readiness probe',
  description:
    'Checks database connectivity and shutdown state. Returns 200 when ready to accept traffic or 503 when unavailable.',
  responses: {
    200: {
      description: 'Service is ready to receive traffic',
      content: {
        'application/json': {
          schema: successResponseSchema(ReadinessDataSchema),
          example: {
            success: true,
            data: {
              status: 'ready',
              checks: {
                database: {
                  ok: true,
                  latencyMs: 3,
                },
              },
            },
          },
        },
      },
    },
    503: {
      description: 'Service is shutting down or database is unreachable',
      content: {
        'application/json': {
          schema: ErrorResponseSchema,
          example: {
            success: false,
            error: {
              code: ERROR_CODES.SERVICE_UNAVAILABLE,
              message: 'Service is not ready',
              requestId: '550e8400-e29b-41d4-a716-446655440000',
            },
          },
        },
      },
    },
    ...standardErrorResponses,
  },
});

registerRoute({
  method: 'get',
  path: API_PREFIX,
  tags: ['System'],
  summary: 'API v1 metadata',
  description: 'Returns basic metadata for the versioned Farm Management System API.',
  responses: {
    200: {
      description: 'API metadata',
      content: {
        'application/json': {
          schema: successResponseSchema(ApiRootDataSchema),
          example: {
            success: true,
            data: {
              name: APP_NAME,
              version: '0.1.0',
              status: 'ok',
              timestamp: '2026-12-18T00:00:00.000Z',
            },
          },
        },
      },
    },
    ...standardErrorResponses,
  },
});
