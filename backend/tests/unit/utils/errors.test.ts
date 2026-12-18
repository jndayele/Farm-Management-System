import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../../src/constants/errorCodes.js';
import {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthorizedError,
  ValidationError,
} from '../../../src/utils/errors.js';

describe('AppError hierarchy', () => {
  it('constructs each subclass with expected status, code, default message, and prototype', () => {
    const cases = [
      {
        err: new BadRequestError(),
        cls: BadRequestError,
        status: 400,
        code: ERROR_CODES.BAD_REQUEST,
        message: 'Bad request',
      },
      {
        err: new UnauthorizedError(),
        cls: UnauthorizedError,
        status: 401,
        code: ERROR_CODES.UNAUTHORIZED,
        message: 'Unauthorized',
      },
      {
        err: new ForbiddenError(),
        cls: ForbiddenError,
        status: 403,
        code: ERROR_CODES.FORBIDDEN,
        message: 'Forbidden',
      },
      {
        err: new NotFoundError(),
        cls: NotFoundError,
        status: 404,
        code: ERROR_CODES.NOT_FOUND,
        message: 'Resource not found',
      },
      {
        err: new ConflictError(),
        cls: ConflictError,
        status: 409,
        code: ERROR_CODES.CONFLICT,
        message: 'Resource conflict',
      },
      {
        err: new PayloadTooLargeError(),
        cls: PayloadTooLargeError,
        status: 413,
        code: ERROR_CODES.PAYLOAD_TOO_LARGE,
        message: 'Payload too large',
      },
      {
        err: new ValidationError(),
        cls: ValidationError,
        status: 422,
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Validation failed',
      },
      {
        err: new TooManyRequestsError(),
        cls: TooManyRequestsError,
        status: 429,
        code: ERROR_CODES.RATE_LIMITED,
        message: 'Too many requests',
      },
      {
        err: new ServiceUnavailableError(),
        cls: ServiceUnavailableError,
        status: 503,
        code: ERROR_CODES.SERVICE_UNAVAILABLE,
        message: 'Service unavailable',
      },
    ];

    for (const c of cases) {
      expect(c.err).toBeInstanceOf(Error);
      expect(c.err).toBeInstanceOf(AppError);
      expect(c.err).toBeInstanceOf(c.cls);
      expect(c.err.statusCode).toBe(c.status);
      expect(c.err.code).toBe(c.code);
      expect(c.err.message).toBe(c.message);
      expect(c.err.isOperational).toBe(true);
      expect(c.err.name).toBe(c.cls.name);
      expect(c.err.stack).toBeTruthy();
    }
  });

  it('preserves custom message and details', () => {
    const details = [{ path: 'body.email', message: 'Invalid email' }];
    const err = new ValidationError('Invalid input', details);

    expect(err.message).toBe('Invalid input');
    expect(err.details).toEqual(details);
  });
});
