import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import { errorHandlerMiddleware } from '../../../src/middlewares/errorHandler.js';
import { ConflictError, ValidationError } from '../../../src/utils/errors.js';

function createMockContext(options?: { requestId?: string; headersSent?: boolean }) {
  const json = vi.fn().mockReturnThis();
  const status = vi.fn().mockReturnValue({ json });
  const req = { id: options?.requestId ?? 'req-test-1234' } as unknown as Request;
  const res = {
    headersSent: options?.headersSent ?? false,
    status,
    json,
  } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;

  return { req, res, status, json, next };
}

describe('errorHandlerMiddleware', () => {
  it('maps AppError to its status, code, message, and details', () => {
    const { req, res, status, json, next } = createMockContext();
    const err = new ValidationError('Invalid payload', [
      { path: 'body.name', message: 'Required' },
    ]);

    errorHandlerMiddleware(err, req, res, next);

    expect(status).toHaveBeenCalledWith(422);
    expect(json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Validation failed' === err.message ? err.message : 'Invalid payload',
        details: [{ path: 'body.name', message: 'Required' }],
        requestId: 'req-test-1234',
      },
    });
  });

  it('maps AppError without details cleanly', () => {
    const { req, res, status, json, next } = createMockContext();
    const err = new ConflictError('Already taken');

    errorHandlerMiddleware(err, req, res, next);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: ERROR_CODES.CONFLICT,
        message: 'Already taken',
        requestId: 'req-test-1234',
      },
    });
  });

  it('maps ZodError to 422 VALIDATION_ERROR', () => {
    const { req, res, status, json, next } = createMockContext();
    const parsed = z.object({ email: z.email() }).safeParse({ email: 'bad' });
    if (parsed.success) {
      throw new Error('Expected validation failure');
    }

    errorHandlerMiddleware(parsed.error, req, res, next);

    expect(status).toHaveBeenCalledWith(422);
    const body = json.mock.calls[0]?.[0] as {
      success: boolean;
      error: { code: string; details?: Array<{ path?: string }> };
    };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(body.error.details?.[0]?.path).toBe('email');
  });

  it('maps Prisma P2002 to 409 CONFLICT without exposing target columns', () => {
    const { req, res, status, json, next } = createMockContext();
    const err = new Prisma.PrismaClientKnownRequestError(
      'Unique constraint failed on the fields: (`tenant_id`, `email`)',
      {
        code: 'P2002',
        clientVersion: '7.10.1',
        meta: { target: ['tenant_id', 'email'] },
      },
    );

    errorHandlerMiddleware(err, req, res, next);

    expect(status).toHaveBeenCalledWith(409);
    const payload = JSON.stringify(json.mock.calls[0]?.[0]);
    expect(payload).toContain(ERROR_CODES.CONFLICT);
    expect(payload).not.toContain('tenant_id');
    expect(payload).not.toContain('email');
  });

  it('maps Prisma P2025 to 404 NOT_FOUND', () => {
    const { req, res, status, json, next } = createMockContext();
    const err = {
      name: 'PrismaClientKnownRequestError',
      code: 'P2025',
      message: 'An operation failed because it depends on one or more records that were required',
    };

    errorHandlerMiddleware(err, req, res, next);

    expect(status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: ERROR_CODES.NOT_FOUND,
        message: 'Resource not found',
        requestId: 'req-test-1234',
      },
    });
  });

  it('maps body-parser malformed JSON and payload too large errors', () => {
    const parseCtx = createMockContext();
    errorHandlerMiddleware(
      { type: 'entity.parse.failed', message: 'Unexpected token }' },
      parseCtx.req,
      parseCtx.res,
      parseCtx.next,
    );
    expect(parseCtx.status).toHaveBeenCalledWith(400);
    expect(parseCtx.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Malformed JSON',
        requestId: 'req-test-1234',
      },
    });

    const largeCtx = createMockContext();
    errorHandlerMiddleware(
      { type: 'entity.too.large', message: 'request entity too large' },
      largeCtx.req,
      largeCtx.res,
      largeCtx.next,
    );
    expect(largeCtx.status).toHaveBeenCalledWith(413);
    expect(largeCtx.json).toHaveBeenCalledWith({
      success: false,
      error: {
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Payload too large',
        requestId: 'req-test-1234',
      },
    });
  });

  it('maps unknown errors to 500 INTERNAL_ERROR without leaking message or stack', () => {
    const { req, res, status, json, next } = createMockContext();
    const secretErr = new Error('SELECT * FROM users WHERE secret_key = "TOP_SECRET_123"');

    errorHandlerMiddleware(secretErr, req, res, next);

    expect(status).toHaveBeenCalledWith(500);
    const payload = json.mock.calls[0]?.[0] as Record<string, unknown>;
    const serialized = JSON.stringify(payload);
    expect(payload).toEqual({
      success: false,
      error: {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Something went wrong',
        requestId: 'req-test-1234',
      },
    });
    expect(serialized).not.toContain('TOP_SECRET_123');
    expect(serialized).not.toContain('SELECT *');
    expect(serialized).not.toContain('stack');
  });

  it('delegates to next(err) when headers were already sent', () => {
    const { req, res, status, next } = createMockContext({ headersSent: true });
    const err = new Error('late failure');

    errorHandlerMiddleware(err, req, res, next);

    expect(status).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(err);
  });
});
