import type { Request } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { getRequestContext } from '../../../src/utils/requestContext.js';

function createReq(options: { ip?: string; id?: string; userAgent?: string }): Request {
  return {
    ip: options.ip ?? '127.0.0.1',
    id: options.id ?? 'req-123',
    header: vi.fn((name: string) =>
      name.toLowerCase() === 'user-agent' ? options.userAgent : undefined,
    ),
  } as unknown as Request;
}

describe('getRequestContext', () => {
  it('extracts ip, request id, and user agent', () => {
    const req = createReq({
      ip: '10.0.0.8',
      id: 'request-1',
      userAgent: 'FarmApp/1.0',
    });

    expect(getRequestContext(req)).toEqual({
      ipAddress: '10.0.0.8',
      userAgent: 'FarmApp/1.0',
      requestId: 'request-1',
    });
  });

  it('truncates a user agent longer than 255 characters', () => {
    const longUserAgent = 'a'.repeat(300);
    const req = createReq({ userAgent: longUserAgent });

    const context = getRequestContext(req);

    expect(context.userAgent).toHaveLength(255);
    expect(context.userAgent).toBe(longUserAgent.slice(0, 255));
  });

  it('handles a missing user-agent header', () => {
    const req = createReq({ ip: '10.0.0.9', id: 'request-2' });

    const context = getRequestContext(req);

    expect(context).toEqual({
      ipAddress: '10.0.0.9',
      requestId: 'request-2',
    });
    expect(context.userAgent).toBeUndefined();
  });
});
