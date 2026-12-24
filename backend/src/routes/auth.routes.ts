import { Router } from 'express';
import { login, logout, me, register } from '../controllers/auth.controller.js';
import { authenticate } from '../middlewares/authenticate.js';
import { createAuthRateLimiter } from '../middlewares/rateLimit.js';
import { validate } from '../middlewares/validate.js';
import { loginSchema, registerSchema } from '../validators/auth.validators.js';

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

  return router;
}

export const authRouter: Router = createAuthRouter();
