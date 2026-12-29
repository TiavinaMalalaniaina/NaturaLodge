import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { can } from '../middleware/can';
import { asyncHandler } from '../middleware/asyncHandler';
import { staffPasswordSchema, staffSchema, staffUpdateSchema } from '../validation/staff.schema';
import * as staffService from '../services/staff.service';

export const staffRouter = Router();
staffRouter.use(authenticate);

staffRouter.get('/', can('staff.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await staffService.list(req.user!));
}));

// Rôles visibles depuis l'annuaire : /api/roles exige permissions.manage.
staffRouter.get('/roles', can('staff.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await staffService.listRoles(req.user!));
}));

staffRouter.get('/:id', can('staff.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await staffService.getById(req.params.id, req.user!));
}));

staffRouter.post('/', can('staff.create'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = staffSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await staffService.create(parsed.data, req.user!));
}));

staffRouter.patch('/:id', can('staff.update'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = staffUpdateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await staffService.update(req.params.id, parsed.data, req.user!));
}));

staffRouter.patch('/:id/password', can('staff.manage_password'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = staffPasswordSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  await staffService.resetPassword(req.params.id, parsed.data.password, req.user!);
  res.json({ success: true });
}));

staffRouter.post('/:id/revoke-sessions', can('staff.manage_password'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  await staffService.revokeSessions(req.params.id, req.user!);
  res.status(204).send();
}));

staffRouter.delete('/:id', can('staff.delete'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  await staffService.remove(req.params.id, req.user!);
  res.status(204).send();
}));
