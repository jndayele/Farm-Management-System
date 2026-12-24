import type { AuthUser } from '../utils/policies.js';

export {};

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
      validated?: {
        body?: unknown;
        query?: unknown;
        params?: unknown;
      };
    }
  }
}
