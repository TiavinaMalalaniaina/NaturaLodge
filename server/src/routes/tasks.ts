import { Router, Response } from 'express';
import { authenticate, AuthRequest } from '../middleware/auth';
import { can } from '../middleware/can';
import { asyncHandler } from '../middleware/asyncHandler';
import {
  assignTasksSchema, cancelTaskSchema, checkItemSchema, commentTaskSchema, completeTaskSchema, completeTasksSchema,
  createTaskSchema, createTasksSchema, taskListQuerySchema, updateTaskSchema,
} from '../validation/task.schema';
import * as taskService from '../services/task.service';

export const tasksRouter = Router();
tasksRouter.use(authenticate);

// Routes fixes avant /:id, sinon Express les prendrait pour un id de tâche.
tasksRouter.get('/mine', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.listMine(req.user!.id));
}));

tasksRouter.get('/assignees', can('tasks.manage'), asyncHandler(async (_req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.assignees());
}));

tasksRouter.post('/complete', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = completeTasksSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.completeMany(parsed.data.ids, req.user!.id));
}));

tasksRouter.get('/', can('tasks.view_all'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = taskListQuerySchema.safeParse(req.query);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.list(parsed.data, req.user!.id));
}));

tasksRouter.post('/', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = createTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await taskService.create(parsed.data, req.user!.id));
}));

tasksRouter.post('/assign', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = assignTasksSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.assignMany(parsed.data.ids, parsed.data.assignment, req.user!.id));
}));

tasksRouter.post('/batch', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = createTasksSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await taskService.createMany(parsed.data, req.user!.id));
}));

tasksRouter.get('/:id', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.get(req.params.id, req.user!.id));
}));

tasksRouter.patch('/:id', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = updateTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.update(req.params.id, parsed.data, req.user!.id));
}));

tasksRouter.post('/:id/start', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.start(req.params.id, req.user!.id));
}));

tasksRouter.post('/:id/claim', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.claim(req.params.id, req.user!.id));
}));

tasksRouter.post('/:id/release', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.release(req.params.id, req.user!.id));
}));

tasksRouter.post('/:id/complete', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = completeTaskSchema.safeParse(req.body ?? {});
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.complete(req.params.id, parsed.data.comment, req.user!.id));
}));

tasksRouter.post('/:id/reopen', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  res.json(await taskService.reopen(req.params.id, req.user!.id));
}));

tasksRouter.post('/:id/cancel', can('tasks.manage'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = cancelTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.cancel(req.params.id, parsed.data.reason, req.user!.id));
}));

tasksRouter.put('/:id/checklist/:checklistItemId', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = checkItemSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.json(await taskService.checkItem(req.params.id, req.params.checklistItemId, parsed.data.done, req.user!.id));
}));

tasksRouter.post('/:id/comments', can('tasks.view'), asyncHandler(async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = commentTaskSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await taskService.comment(req.params.id, parsed.data.comment, req.user!.id));
}));
