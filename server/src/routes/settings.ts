import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { can } from '../middleware/can';
import { asyncHandler } from '../middleware/asyncHandler';
import { updateSettingsSchema } from '../validation/settings.schema';
import * as settingsService from '../services/settings.service';

export const settingsRouter = Router();
settingsRouter.use(authenticate);

// GET /settings  ──  lu par tout le personnel (taux de TVA proposé sur les factures)
settingsRouter.get('/', asyncHandler(async (_req: AuthRequest, res: Response): Promise<void> => {
  res.json(await settingsService.getSettings());
}));

settingsRouter.patch('/', can('settings.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = updateSettingsSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await settingsService.updateSettings(parsed.data));
}));
