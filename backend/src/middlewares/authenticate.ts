import type { Request, RequestHandler } from 'express';
import { getPrisma } from '../config/database.js';
import { verifyAccessToken } from '../services/auth/accessToken.service.js';
import { readAccessCookie } from '../utils/cookies.js';
import { UnauthorizedError } from '../utils/errors.js';
import type { AuthUser } from '../utils/policies.js';

const GENERIC_AUTH_ERROR_MESSAGE = 'Invalid or expired session';

export const authenticate: RequestHandler = (req, _res, next) => {
  void (async () => {
    try {
      const token = readAccessCookie(req);
      if (token === undefined || token.length === 0) {
        throw new UnauthorizedError(GENERIC_AUTH_ERROR_MESSAGE);
      }

      const verified = await verifyAccessToken(token);

      const user = await getPrisma().user.findUnique({
        where: { id: verified.userId },
        select: {
          id: true,
          farmId: true,
          role: true,
          isActive: true,
          email: true,
          firstName: true,
          lastName: true,
        },
      });

      if (!user || !user.isActive || user.farmId !== verified.farmId) {
        throw new UnauthorizedError(GENERIC_AUTH_ERROR_MESSAGE);
      }

      req.user = {
        id: user.id,
        farmId: user.farmId,
        role: user.role,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        sessionId: verified.sessionId,
      };

      next();
    } catch (error) {
      next(error);
    }
  })();
};

export function requireAuthenticatedUser(req: Request): AuthUser {
  const user: AuthUser | undefined = req.user;
  if (user === undefined) {
    throw new UnauthorizedError(GENERIC_AUTH_ERROR_MESSAGE);
  }
  return user;
}
