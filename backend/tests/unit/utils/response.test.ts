import type { Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPaginationMeta,
  sendCreated,
  sendNoContent,
  sendSuccess,
} from '../../../src/utils/response.js';

function createMockResponse() {
  const json = vi.fn().mockReturnThis();
  const send = vi.fn().mockReturnThis();
  const status = vi.fn().mockReturnValue({ json, send });

  return {
    res: { status } as unknown as Response,
    status,
    json,
    send,
  };
}

describe('response helpers', () => {
  it('sendSuccess sends 200 with envelope and optional meta', () => {
    const { res, status, json } = createMockResponse();
    sendSuccess(res, { id: '1' });

    expect(status).toHaveBeenCalledWith(200);
    expect(json).toHaveBeenCalledWith({ success: true, data: { id: '1' } });

    const withMeta = createMockResponse();
    const meta = buildPaginationMeta(1, 20, 50);
    sendSuccess(withMeta.res, ['a'], { status: 202, meta });

    expect(withMeta.status).toHaveBeenCalledWith(202);
    expect(withMeta.json).toHaveBeenCalledWith({
      success: true,
      data: ['a'],
      meta,
    });
  });

  it('sendCreated sends 201 with envelope', () => {
    const { res, status, json } = createMockResponse();
    sendCreated(res, { id: 'created-1' });

    expect(status).toHaveBeenCalledWith(201);
    expect(json).toHaveBeenCalledWith({ success: true, data: { id: 'created-1' } });
  });

  it('sendNoContent sends 204 without body', () => {
    const { res, status, send } = createMockResponse();
    sendNoContent(res);

    expect(status).toHaveBeenCalledWith(204);
    expect(send).toHaveBeenCalledTimes(1);
  });

  describe('buildPaginationMeta', () => {
    it('handles 0 total items', () => {
      expect(buildPaginationMeta(1, 20, 0)).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNext: false,
        hasPrev: false,
      });
    });

    it('handles middle and last pages', () => {
      expect(buildPaginationMeta(2, 10, 25)).toEqual({
        page: 2,
        limit: 10,
        total: 25,
        totalPages: 3,
        hasNext: true,
        hasPrev: true,
      });

      expect(buildPaginationMeta(3, 10, 25)).toEqual({
        page: 3,
        limit: 10,
        total: 25,
        totalPages: 3,
        hasNext: false,
        hasPrev: true,
      });
    });

    it('handles limit larger than total', () => {
      expect(buildPaginationMeta(1, 50, 12)).toEqual({
        page: 1,
        limit: 50,
        total: 12,
        totalPages: 1,
        hasNext: false,
        hasPrev: false,
      });
    });
  });
});
