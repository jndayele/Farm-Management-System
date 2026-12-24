import { Router } from 'express';
import {
  changePassword,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  register,
} from '../controllers/auth.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { csrfProtection } from '../middlewares/csrf.js';
import { createAuthRateLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import {
  changePasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
} from '../validators/auth.validators.js';

export function createAuthRouter(): Router {
  const router = Router();

  router.post(
    '/register',
    createAuthRateLimiter('register'),
    validate({ body: registerSchema }),
    register,
  );
  router.post('/login', createAuthRateLimiter('login'), validate({ body: loginSchema }), login);
  router.get('/me', authenticate, me);
  router.post('/logout', createAuthRateLimiter('logout'), logout);
  router.post(
    '/refresh',
    createAuthRateLimiter('refresh'),
    csrfProtection,
    validate({ body: refreshSchema }),
    refresh,
  );
  router.post('/logout-all', authenticate, csrfProtection, logoutAll);
  router.post(
    '/change-password',
    authenticate,
    csrfProtection,
    createAuthRateLimiter('change-password'),
    validate({ body: changePasswordSchema }),
    changePassword,
  );

  return router;
}

export const authRouter: Router = createAuthRouter();
