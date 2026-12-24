import { z } from 'zod';
import { emailSchema, safeString } from './common.js';
import { passwordSchema } from './password.js';

export const registerSchema = z
  .object({
    farmName: safeString({ min: 1, max: 80 }),
    firstName: safeString({ min: 1, max: 80 }),
    lastName: safeString({ min: 1, max: 80 }),
    email: emailSchema,
    phone: safeString({ min: 1, max: 30 }).optional(),
    region: safeString({ min: 1, max: 80 }).optional(),
    district: safeString({ min: 1, max: 80 }).optional(),
    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ error: 'Password is required' })
      .min(1, { error: 'Password is required' })
      .max(128, { error: 'Password must be at most 128 characters' }),
  })
  .strict();

export const refreshSchema = z.preprocess(
  (val) => (val === undefined ? {} : val),
  z.object({}).strict(),
);

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Current password is required' })
      .min(1, { error: 'Current password is required' })
      .max(128, { error: 'Current password must be at most 128 characters' }),
    newPassword: passwordSchema,
  })
  .strict();

export const forgotPasswordSchema = z
  .object({
    email: emailSchema,
  })
  .strict();

export const resetPasswordSchema = z
  .object({
    token: z
      .string({ error: 'Reset token is required' })
      .min(20, { error: 'Invalid reset token' })
      .max(200, { error: 'Invalid reset token' })
      .regex(/^[A-Za-z0-9_-]+$/, { error: 'Invalid reset token' }),
    newPassword: passwordSchema,
  })
  .strict();

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type RefreshInput = z.infer<typeof refreshSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
