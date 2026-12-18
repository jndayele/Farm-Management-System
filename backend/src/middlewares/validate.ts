import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { z } from 'zod';
import { type ErrorDetail, ValidationError } from '../utils/errors.js';
import { hasForbiddenKeys } from '../utils/sanitize.js';

export interface ValidateSchemas {
  body?: z.ZodType;
  query?: z.ZodType;
  params?: z.ZodType;
}

export type ValidationTarget = 'body' | 'query' | 'params';

function formatZodIssues(
  target: ValidationTarget,
  issues: readonly z.core.$ZodIssue[],
): ErrorDetail[] {
  return issues.map((issue) => {
    const suffix = issue.path.map((segment) => String(segment)).join('.');
    const path = suffix.length > 0 ? `${target}.${suffix}` : target;
    return {
      path,
      message: issue.message,
    };
  });
}

export function validate(schemas: ValidateSchemas): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const details: ErrorDetail[] = [];

    if (req.body !== undefined && hasForbiddenKeys(req.body)) {
      next(
        new ValidationError('Validation failed', [
          { path: 'body', message: 'Request body contains forbidden keys' },
        ]),
      );
      return;
    }

    const validated: NonNullable<Request['validated']> = { ...(req.validated ?? {}) };

    if (schemas.params) {
      const result = schemas.params.safeParse(req.params);
      if (result.success) {
        validated.params = result.data;
      } else {
        details.push(...formatZodIssues('params', result.error.issues));
      }
    }

    if (schemas.query) {
      const result = schemas.query.safeParse(req.query);
      if (result.success) {
        validated.query = result.data;
      } else {
        details.push(...formatZodIssues('query', result.error.issues));
      }
    }

    if (schemas.body) {
      const result = schemas.body.safeParse(req.body);
      if (result.success) {
        validated.body = result.data;
      } else {
        details.push(...formatZodIssues('body', result.error.issues));
      }
    }

    if (details.length > 0) {
      next(new ValidationError('Validation failed', details));
      return;
    }

    req.validated = validated;
    next();
  };
}

export function getValidated<T>(req: Request, key: ValidationTarget): T {
  const value = req.validated?.[key];
  if (value === undefined) {
    throw new Error(`Validated "${key}" is missing on request. Did you apply validate()?`);
  }
  return value as T;
}
