import { z } from 'zod';

export const updateSettingsSchema = z.object({
  defaultTaxRate: z.number().min(0).max(100).optional(),
  // null : tâches de ménage non attribuées.
  cleaningRoleId: z.string().min(1).nullable().optional(),
});

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
