import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getValidated, validate } from '../../../src/middlewares/validate.js';
import { ValidationError } from '../../../src/utils/errors.js';

describe('validate middleware', () => {
  it('parses body, query, and params into req.validated without mutating req.query', () => {
    const queryGetter = vi.fn(() => ({ page: '2' }));
    const querySetter = vi.fn();

    const req = {
      body: { email: 'FARMER@EXAMPLE.COM' },
      params: { id: '123' },
    } as unknown as Request;

    Object.defineProperty(req, 'query', {
      get: queryGetter,
      set: querySetter,
      configurable: true,
    });

    const res = {} as Response;
    const next = vi.fn() as unknown as NextFunction;

    const middleware = validate({
      body: z.object({ email: z.string().transform((v) => v.toLowerCase()) }),
      query: z.object({ page: z.coerce.number().int() }),
      params: z.object({ id: z.string().min(1) }),
    });

    middleware(req, res, next);

    expect(next).toHaveBeenCalledWith();
    expect(querySetter).not.toHaveBeenCalled();
    expect(getValidated<{ email: string }>(req, 'body')).toEqual({ email: 'farmer@example.com' });
    expect(getValidated<{ page: number }>(req, 'query')).toEqual({ page: 2 });
    expect(getValidated<{ id: string }>(req, 'params')).toEqual({ id: '123' });
  });

  it('calls next with ValidationError containing prefixed paths on failure', () => {
    const req = {
      body: { email: 'not-an-email' },
      query: { page: '0' },
      params: { id: '' },
    } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn();

    const middleware = validate({
      body: z.object({ email: z.email() }),
      query: z.object({ page: z.coerce.number().int().min(1) }),
      params: z.object({ id: z.string().min(1) }),
    });

    middleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const error = next.mock.calls[0]?.[0] as unknown;
    expect(error).toBeInstanceOf(ValidationError);
    const validationErr = error as ValidationError;
    expect(validationErr.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'body.email' }),
        expect.objectContaining({ path: 'query.page' }),
        expect.objectContaining({ path: 'params.id' }),
      ]),
    );
  });

  it('rejects bodies containing forbidden keys', () => {
    const req = {
      body: JSON.parse('{"__proto__":{"isAdmin":true}}') as unknown,
      query: {},
      params: {},
    } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn();

    const middleware = validate({
      body: z.object({ name: z.string() }),
    });

    middleware(req, res, next);

    const error = next.mock.calls[0]?.[0] as unknown;
    expect(error).toBeInstanceOf(ValidationError);
    expect((error as ValidationError).details?.[0]?.path).toBe('body');
  });

  it('getValidated throws if validated data is missing', () => {
    const req = {} as Request;
    expect(() => getValidated(req, 'body')).toThrow(/Validated "body" is missing/);
  });
});
