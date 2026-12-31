import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { can } from '../middleware/can';
import { asyncHandler } from '../middleware/asyncHandler';
import { taskTemplateSchema } from '../validation/task.schema';
import * as templateService from '../services/taskTemplate.service';
import { assignees } from '../services/task.service';

export const taskTemplatesRouter = Router();
taskTemplatesRouter.use(authenticate, can('tasks.manage_templates'));

taskTemplatesRouter.get('/', asyncHandler(async (_req: AuthRequest, res: Response): Promise<void> => {
  res.json(await templateService.list());
}));

// Même liste que /tasks/assignees, pour un rôle qui gère les modèles sans avoir tasks.manage.
taskTemplatesRouter.get('/assignees', asyncHandler(async (_req: AuthRequest, res: Response): Promise<void> => {
  res.json(await assignees());
}));

taskTemplatesRouter.get('/:id', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await templateService.get(req.params.id));
}));

taskTemplatesRouter.post('/', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = taskTemplateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await templateService.create(parsed.data, req.user!.id));
}));

taskTemplatesRouter.patch('/:id', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = taskTemplateSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await templateService.update(req.params.id, parsed.data));
}));

taskTemplatesRouter.post('/:id/pause', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await templateService.setActive(req.params.id, false));
}));

taskTemplatesRouter.post('/:id/resume', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await templateService.setActive(req.params.id, true));
}));

taskTemplatesRouter.delete('/:id', asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  await templateService.remove(req.params.id);
  res.status(204).send();
}));
