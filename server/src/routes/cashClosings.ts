import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { can } from '../middleware/can';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  cashDailyReportQuerySchema, countCashClosingSchema, openCashClosingSchema, submitCashClosingSchema,
} from '../validation/cashClosing.schema';
import * as cashClosingService from '../services/cashClosing.service';

export const cashClosingsRouter = Router();
cashClosingsRouter.use(authenticate);

const actor = (req: AuthRequest) => ({ id: req.user!.id, role: req.user!.role });

cashClosingsRouter.get('/daily', can('cash.count'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = cashDailyReportQuerySchema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await cashClosingService.dailyReport(parsed.data.date, actor(req)));
}));

cashClosingsRouter.post('/', can('cash.count'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = openCashClosingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await cashClosingService.open(parsed.data.accountId, actor(req)));
}));

cashClosingsRouter.get('/:id', can('cash.count'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await cashClosingService.get(req.params.id, actor(req)));
}));

cashClosingsRouter.put('/:id/count', can('cash.count'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = countCashClosingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await cashClosingService.count(req.params.id, parsed.data.countedBalance, actor(req)));
}));

cashClosingsRouter.post('/:id/submit', can('cash.count'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = submitCashClosingSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await cashClosingService.submit(req.params.id, parsed.data.comment, actor(req)));
}));

cashClosingsRouter.post('/:id/recount', can('cash.validate'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await cashClosingService.recount(req.params.id, actor(req)));
}));

cashClosingsRouter.post('/:id/validate', can('cash.validate'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await cashClosingService.validate(req.params.id, actor(req)));
}));
