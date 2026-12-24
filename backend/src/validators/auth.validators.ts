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

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
