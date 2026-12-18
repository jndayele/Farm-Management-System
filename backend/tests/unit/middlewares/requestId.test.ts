import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { requestIdMiddleware } from '../../../src/middlewares/requestId.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createMockReqRes(incomingHeader?: string) {
  const req = {
    header: vi.fn((name: string) =>
      name.toLowerCase() === 'x-request-id' ? incomingHeader : undefined,
    ),
  } as unknown as Request;

  const setHeader = vi.fn();
  const res = { setHeader } as unknown as Response;
  const next = vi.fn() as unknown as NextFunction;

  return { req, res, setHeader, next };
}

describe('requestIdMiddleware', () => {
  it('reuses a valid incoming X-Request-Id header', () => {
    const { req, res, setHeader, next } = createMockReqRes('req_12345.abc-9');

    requestIdMiddleware(req, res, next);

    expect(req.id).toBe('req_12345.abc-9');
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'req_12345.abc-9');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('generates a UUID when header is missing or invalid', () => {
    const missing = createMockReqRes(undefined);
    requestIdMiddleware(missing.req, missing.res, missing.next);
    expect(missing.req.id).toMatch(UUID_REGEX);
    expect(missing.setHeader).toHaveBeenCalledWith('X-Request-Id', missing.req.id);

    const tooShort = createMockReqRes('short');
    requestIdMiddleware(tooShort.req, tooShort.res, tooShort.next);
    expect(tooShort.req.id).toMatch(UUID_REGEX);

    const badChars = createMockReqRes('invalid header with spaces!@#');
    requestIdMiddleware(badChars.req, badChars.res, badChars.next);
    expect(badChars.req.id).toMatch(UUID_REGEX);
  });
});
