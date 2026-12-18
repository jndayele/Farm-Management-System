import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { notFoundMiddleware } from '../../../src/middlewares/notFound.js';
import { NotFoundError } from '../../../src/utils/errors.js';

describe('notFoundMiddleware', () => {
  it('calls next with a NotFoundError containing method and path', () => {
    const req = { method: 'GET', path: '/api/v1/unknown' } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn();

    notFoundMiddleware(req, res, next);

    expect(next).toHaveBeenCalledTimes(1);
    const error = next.mock.calls[0]?.[0] as unknown;
    expect(error).toBeInstanceOf(NotFoundError);
    expect((error as NotFoundError).message).toBe('Route GET /api/v1/unknown not found');
    expect((error as NotFoundError).statusCode).toBe(404);
  });
});
