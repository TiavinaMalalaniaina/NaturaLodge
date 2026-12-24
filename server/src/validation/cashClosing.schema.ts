import { z } from 'zod';

export const openCashClosingSchema = z.object({
  accountId: z.string().min(1),
});

export const countCashClosingSchema = z.object({
  countedBalance: z.number().int().min(0).max(1_000_000_000),
});

export const submitCashClosingSchema = z.object({
  comment: z.string().trim().max(1000).optional(),
});

export const cashDailyReportQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type CountCashClosingInput = z.infer<typeof countCashClosingSchema>;
