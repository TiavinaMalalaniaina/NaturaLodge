import { z } from 'zod';
import { passwordSchema } from './staff.schema';

// Validation schema for resetting password
export const resetPasswordSchema = z.object({
  token: z.string().min(1, 'Token de réinitialisation invalide'),
  password: passwordSchema,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
