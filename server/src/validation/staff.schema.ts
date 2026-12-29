import { z } from 'zod';
import { UserStatus } from '@prisma/client';

// bcrypt ignore tout ce qui dépasse 72 octets.
export const passwordSchema = z.string().min(8, 'Le mot de passe doit contenir au moins 8 caractères')
  .refine(p => Buffer.byteLength(p) <= 72, 'Mot de passe trop long');

const nameSchema = z.string().trim().min(1).max(100);
const emailSchema = z.string().trim().toLowerCase().email().max(200);

export const staffSchema = z.object({
  username: z.string().trim().min(3).max(50).regex(/^[a-z0-9._-]+$/i, 'Lettres, chiffres, points, tirets uniquement'),
  email: emailSchema.optional(),
  password: passwordSchema,
  name: nameSchema,
  roleId: z.string().min(1),
  status: z.nativeEnum(UserStatus).optional(),
  avatar: z.string().optional(),
});

// `email: null` efface l'adresse.
export const staffUpdateSchema = staffSchema.omit({ password: true }).partial().extend({ email: emailSchema.nullable().optional() });

export const staffPasswordSchema = z.object({ password: passwordSchema });

export const accountUpdateSchema = z.object({ name: nameSchema.optional(), email: emailSchema.nullable().optional() });

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema });

export type StaffInput = z.infer<typeof staffSchema>;
export type StaffUpdateInput = z.infer<typeof staffUpdateSchema>;
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
