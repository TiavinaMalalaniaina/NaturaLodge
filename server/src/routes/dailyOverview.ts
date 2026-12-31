import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { asyncHandler } from '../middleware/asyncHandler';
import { dailyOverviewQuerySchema } from '../validation/dailyOverview.schema';
import * as dailyOverviewService from '../services/dailyOverview.service';

export const dailyOverviewRouter = Router();
dailyOverviewRouter.use(authenticate);

// GET /daily-overview?date=  ──  réservations, trésorerie et dépenses d'une journée. Pas de `can` :
// chaque partie suit sa propre permission dans le service, et vaut null sans elle.
dailyOverviewRouter.get('/', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = dailyOverviewQuerySchema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await dailyOverviewService.get(parsed.data.date, req.user!.role, req.user!.id));
}));
