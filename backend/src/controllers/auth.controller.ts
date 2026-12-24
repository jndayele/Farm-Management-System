import type { CookieOptions, Request, Response } from 'express';
import { getEnv } from '../config/env.js';
import { COOKIE_NAMES } from '../constants/auth.js';
import { requireAuthenticatedUser } from '../middlewares/authenticate.js';
import { getValidated } from '../middlewares/validate.js';
import * as authService from '../services/auth/auth.service.js';
import * as passwordResetService from '../services/auth/passwordReset.service.js';
import {
  clearAuthCookies,
  readCsrfCookie,
  readRefreshCookie,
  setAuthCookies,
} from '../utils/cookies.js';
import { generateCsrfToken } from '../utils/csrf.js';
import { UnauthorizedError } from '../utils/errors.js';
import { getRequestContext } from '../utils/requestContext.js';
import { sendCreated, sendNoContent, sendSuccess } from '../utils/response.js';
import type {
  ChangePasswordInput,
  ForgotPasswordInput,
  LoginInput,
  RegisterInput,
  ResetPasswordInput,
} from '../validators/auth.validators.js';

const INVALID_SESSION_MESSAGE = 'Invalid or expired session';
const FORGOT_PASSWORD_MESSAGE = 'If an account exists for that email, a reset link has been sent.';
const RESET_PASSWORD_MESSAGE = 'Password has been reset. Please log in.';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

function csrfCookieOptions(): CookieOptions {
  const env = getEnv();
  const options: CookieOptions = {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * MILLISECONDS_PER_DAY,
  };

  if (env.COOKIE_DOMAIN) {
    options.domain = env.COOKIE_DOMAIN;
  }

  return options;
}

export async function register(req: Request, res: Response): Promise<void> {
  const input = getValidated<RegisterInput>(req, 'body');
  const result = await authService.register(input, getRequestContext(req));

  setAuthCookies(res, result.tokens);
  sendCreated(res, {
    user: result.user,
    farm: result.farm,
    csrfToken: result.tokens.csrfToken,
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const input = getValidated<LoginInput>(req, 'body');
  const result = await authService.login(input, getRequestContext(req));

  setAuthCookies(res, result.tokens);
  sendSuccess(res, {
    user: result.user,
    farm: result.farm,
    csrfToken: result.tokens.csrfToken,
  });
}

export async function me(req: Request, res: Response): Promise<void> {
  const authUser = requireAuthenticatedUser(req);
  const result = await authService.getMe(authUser);

  let csrfToken = readCsrfCookie(req);
  if (!csrfToken) {
    csrfToken = generateCsrfToken();
    res.cookie(COOKIE_NAMES.CSRF, csrfToken, csrfCookieOptions());
  }

  sendSuccess(res, {
    user: result.user,
    farm: result.farm,
    permissions: result.permissions,
    csrfToken,
  });
}

export async function logout(req: Request, res: Response): Promise<void> {
  const refreshToken = readRefreshCookie(req);
  await authService.logout(refreshToken, getRequestContext(req));

  clearAuthCookies(res);
  sendNoContent(res);
}

export async function refresh(req: Request, res: Response): Promise<void> {
  const refreshToken = readRefreshCookie(req);

  try {
    const result = await authService.refreshSession(refreshToken, getRequestContext(req));
    setAuthCookies(res, result.tokens);
    sendSuccess(res, {
      user: result.user,
      farm: result.farm,
      csrfToken: result.tokens.csrfToken,
    });
  } catch {
    clearAuthCookies(res);
    throw new UnauthorizedError(INVALID_SESSION_MESSAGE);
  }
}

export async function logoutAll(req: Request, res: Response): Promise<void> {
  const authUser = requireAuthenticatedUser(req);
  await authService.logoutAll(authUser, getRequestContext(req));

  clearAuthCookies(res);
  sendNoContent(res);
}

export async function changePassword(req: Request, res: Response): Promise<void> {
  const authUser = requireAuthenticatedUser(req);
  const input = getValidated<ChangePasswordInput>(req, 'body');

  await authService.changePassword(authUser, input, getRequestContext(req));
  sendSuccess(res, { message: 'Password changed' });
}

export async function forgotPassword(req: Request, res: Response): Promise<void> {
  const input = getValidated<ForgotPasswordInput>(req, 'body');
  await passwordResetService.requestReset(input, getRequestContext(req));

  sendSuccess(res, { message: FORGOT_PASSWORD_MESSAGE }, { status: 202 });
}

export async function resetPassword(req: Request, res: Response): Promise<void> {
  const input = getValidated<ResetPasswordInput>(req, 'body');
  await passwordResetService.completeReset(input, getRequestContext(req));

  sendSuccess(res, { message: RESET_PASSWORD_MESSAGE });
}
