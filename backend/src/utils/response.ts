import type { Response } from 'express';
import type { ErrorCode } from '../constants/errorCodes.js';
import type { ErrorDetail } from './errors.js';

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export interface SuccessResponse<T> {
  success: true;
  data: T;
  meta?: object;
}

export interface ErrorResponse {
  success: false;
  error: {
    code: ErrorCode;
    message: string;
    details?: ErrorDetail[];
    requestId: string;
  };
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  options?: { status?: number; meta?: object },
): Response {
  const status = options?.status ?? 200;
  const body: SuccessResponse<T> =
    options?.meta !== undefined
      ? { success: true, data, meta: options.meta }
      : { success: true, data };
  return res.status(status).json(body);
}

export function sendCreated<T>(res: Response, data: T): Response {
  return sendSuccess(res, data, { status: 201 });
}

export function sendNoContent(res: Response): Response {
  return res.status(204).send();
}

export function buildPaginationMeta(page: number, limit: number, total: number): PaginationMeta {
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNext: page < totalPages,
    hasPrev: page > 1 && totalPages > 0,
  };
}
