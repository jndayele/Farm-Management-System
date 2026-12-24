import type { NextFunction, Request, RequestHandler } from 'express';
import { AUDIT_ACTIONS } from '../constants/auditActions.js';
import { type Permission, hasAllPermissions, hasAnyPermission } from '../constants/permissions.js';
import { recordAuditSafe } from '../services/audit.service.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';
import { getRequestContext } from '../utils/requestContext.js';

const GENERIC_AUTH_ERROR_MESSAGE = 'Invalid or expired session';
const GENERIC_FORBIDDEN_MESSAGE = 'You do not have permission to perform this action';

function auditPermissionDenied(req: Request, permissions: readonly Permission[]): Promise<void> {
  const user = req.user;
  if (user === undefined) {
    return Promise.resolve();
  }

  return recordAuditSafe({
    action: AUDIT_ACTIONS.PERMISSION_DENIED,
    userId: user.id,
    farmId: user.farmId,
    entityType: 'permission',
    metadata: {
      permissions,
      method: req.method,
      path: req.path,
    },
    context: getRequestContext(req),
  });
}

export function requirePermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next: NextFunction): void => {
    void (async () => {
      try {
        const user = req.user;
        if (user === undefined) {
          throw new UnauthorizedError(GENERIC_AUTH_ERROR_MESSAGE);
        }

        if (!hasAllPermissions(user.role, permissions)) {
          await auditPermissionDenied(req, permissions);
          throw new ForbiddenError(GENERIC_FORBIDDEN_MESSAGE);
        }

        next();
      } catch (error) {
        next(error);
      }
    })();
  };
}

export function requireAnyPermission(...permissions: Permission[]): RequestHandler {
  return (req, _res, next: NextFunction): void => {
    void (async () => {
      try {
        const user = req.user;
        if (user === undefined) {
          throw new UnauthorizedError(GENERIC_AUTH_ERROR_MESSAGE);
        }

        if (!hasAnyPermission(user.role, permissions)) {
          await auditPermissionDenied(req, permissions);
          throw new ForbiddenError(GENERIC_FORBIDDEN_MESSAGE);
        }

        next();
      } catch (error) {
        next(error);
      }
    })();
  };
}
