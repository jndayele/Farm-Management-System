import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getEnv } from '../config/env.js';
import { CSRF_HEADER } from '../constants/security.js';
import { readCsrfCookie } from '../utils/cookies.js';
import { isCsrfTokenValid } from '../utils/csrf.js';
import { ForbiddenError } from '../utils/errors.js';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isUnsafeMethod(req: Request): boolean {
  return UNSAFE_METHODS.has(req.method.toUpperCase());
}

export const originCheck: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!isUnsafeMethod(req)) {
    next();
    return;
  }

  const origin = req.header('origin');
  if (origin !== undefined && !getEnv().CORS_ORIGINS.includes(origin)) {
    next(new ForbiddenError('Origin not allowed'));
    return;
  }

  next();
};

export const csrfProtection: RequestHandler = (
  req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!isUnsafeMethod(req)) {
    next();
    return;
  }

  const headerValue = req.header(CSRF_HEADER);
  const cookieValue = readCsrfCookie(req);

  if (!isCsrfTokenValid(headerValue, cookieValue)) {
    next(new ForbiddenError('Invalid CSRF token'));
    return;
  }

  next();
};
