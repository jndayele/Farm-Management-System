import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { createLogger } from '../config/logger.js';
import { ERROR_CODES, type ErrorCode } from '../constants/errorCodes.js';
import { AppError, type ErrorDetail } from '../utils/errors.js';
import type { ErrorResponse } from '../utils/response.js';

const errorLogger = createLogger('error-handler');

interface NormalizedError {
  statusCode: number;
  code: ErrorCode;
  message: string;
  details?: ErrorDetail[];
}

function getPrismaErrorCode(err: unknown): string | undefined {
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    return err.code;
  }
  if (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    err.name === 'PrismaClientKnownRequestError' &&
    'code' in err &&
    typeof (err as { code: unknown }).code === 'string'
  ) {
    return (err as { code: string }).code;
  }
  return undefined;
}

function getBodyParserErrorType(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'type' in err && typeof err.type === 'string') {
    return (err as { type: string }).type;
  }
  return undefined;
}

function normalizeError(err: unknown): NormalizedError {
  if (err instanceof AppError) {
    return {
      statusCode: err.statusCode,
      code: err.code,
      message: err.message,
      ...(err.details !== undefined ? { details: err.details } : {}),
    };
  }

  if (err instanceof ZodError) {
    const details: ErrorDetail[] = err.issues.map((issue) => {
      const path = issue.path.map((segment) => String(segment)).join('.');
      return path.length > 0 ? { path, message: issue.message } : { message: issue.message };
    });
    return {
      statusCode: 422,
      code: ERROR_CODES.VALIDATION_ERROR,
      message: 'Validation failed',
      details,
    };
  }

  const prismaCode = getPrismaErrorCode(err);
  if (prismaCode === 'P2002') {
    return {
      statusCode: 409,
      code: ERROR_CODES.CONFLICT,
      message: 'Resource already exists',
    };
  }
  if (prismaCode === 'P2025') {
    return {
      statusCode: 404,
      code: ERROR_CODES.NOT_FOUND,
      message: 'Resource not found',
    };
  }

  const bodyParserType = getBodyParserErrorType(err);
  if (bodyParserType === 'entity.parse.failed') {
    return {
      statusCode: 400,
      code: ERROR_CODES.BAD_REQUEST,
      message: 'Malformed JSON',
    };
  }
  if (bodyParserType === 'entity.too.large') {
    return {
      statusCode: 413,
      code: ERROR_CODES.PAYLOAD_TOO_LARGE,
      message: 'Payload too large',
    };
  }

  return {
    statusCode: 500,
    code: ERROR_CODES.INTERNAL_ERROR,
    message: 'Something went wrong',
  };
}

export function errorHandlerMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = typeof req.id === 'string' && req.id.length > 0 ? req.id : 'unknown';
  const normalized = normalizeError(err);

  if (normalized.statusCode >= 500) {
    errorLogger.error({ err, requestId }, 'Unhandled error');
  } else {
    errorLogger.warn({ code: normalized.code, requestId }, 'Request error');
  }

  const payload: ErrorResponse = {
    success: false,
    error: {
      code: normalized.code,
      message: normalized.message,
      ...(normalized.details !== undefined ? { details: normalized.details } : {}),
      requestId,
    },
  };

  res.status(normalized.statusCode).json(payload);
}
