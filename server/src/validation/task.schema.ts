import { z } from 'zod';

const title       = z.string().trim().min(1).max(120);
const description = z.string().trim().max(2000);
const priority    = z.enum(['NORMAL', 'URGENT']);
const dueDate     = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(v => { const d = new Date(`${v}T00:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v); }, 'Date invalide');
const dueTime     = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const comment     = z.string().trim().max(1000);
const boolFlag    = z.enum(['true', 'false']).transform(v => v === 'true');

// Une personne ou un rôle, jamais les deux.
const assignment = z.object({ type: z.enum(['user', 'role']), id: z.string().min(1) });

export const taskListQuerySchema = z.object({
  status:     z.enum(['open', 'todo', 'in_progress', 'done', 'cancelled', 'all']).default('open'),
  assigneeId: z.string().min(1).optional(),
  roleId:     z.string().min(1).optional(),
  unassigned: boolFlag.optional(),
  due:        z.enum(['overdue', 'today']).optional(),
  priority:   priority.optional(),
  roomId:     z.string().min(1).optional(),
  search:     z.string().trim().max(120).optional(),
  page:       z.coerce.number().int().min(1).default(1),
  limit:      z.coerce.number().int().min(1).max(100).default(20),
});

export const createTaskSchema = z.object({
  title,
  description: description.default(''),
  priority:    priority.default('NORMAL'),
  dueDate:     dueDate.nullable().default(null),
  dueTime:     dueTime.nullable().default(null),
  roomId:      z.string().min(1).nullable().default(null),
  assignment:  assignment.nullable().default(null),
});

// Plusieurs tâches d'un coup : un titre chacune, tout le reste en commun.
export const createTasksSchema = createTaskSchema.omit({ title: true }).extend({ titles: z.array(title).min(1).max(50) });

export const updateTaskSchema = z.object({
  title:       title.optional(),
  description: description.optional(),
  priority:    priority.optional(),
  dueDate:     dueDate.nullable().optional(),
  dueTime:     dueTime.nullable().optional(),
  roomId:      z.string().min(1).nullable().optional(),
  assignment:  assignment.nullable().optional(),
});

export const completeTaskSchema  = z.object({ comment: comment.default('') });
const ids = z.array(z.string().min(1)).min(1).max(50);
export const completeTasksSchema = z.object({ ids });
// `assignment` obligatoire : null retire l'attribution, l'oublier est une erreur.
export const assignTasksSchema   = z.object({ ids, assignment: assignment.nullable() });
export const cancelTaskSchema    = z.object({ reason: z.string().trim().min(1).max(300) });
export const commentTaskSchema   = z.object({ comment: comment.min(1) });

export const checkItemSchema     = z.object({ done: z.boolean() });

export const taskTemplateSchema = z.object({
  title,
  description: description.default(''),
  priority:    priority.default('NORMAL'),
  frequency:   z.enum(['DAILY', 'WEEKLY', 'MONTHLY']),
  weekdays:    z.array(z.number().int().min(1).max(7)).max(7).default([]).transform(days => [...new Set(days)].sort()),
  monthDay:    z.number().int().min(1).max(31).nullable().default(null),
  dueTime:     dueTime.nullable().default(null),
  roomId:      z.string().min(1).nullable().default(null),
  assignment:  assignment.nullable().default(null),
  checklist:   z.array(title).max(30).default([]),
}).superRefine((v, ctx) => {
  if (v.frequency === 'WEEKLY' && !v.weekdays.length) ctx.addIssue({ code: 'custom', path: ['weekdays'], message: 'Choisissez au moins un jour.' });
  if (v.frequency === 'MONTHLY' && v.monthDay === null) ctx.addIssue({ code: 'custom', path: ['monthDay'], message: 'Choisissez un jour du mois.' });
}).transform(v => ({
  ...v,
  weekdays: v.frequency === 'WEEKLY' ? v.weekdays : [],
  monthDay: v.frequency === 'MONTHLY' ? v.monthDay : null,
}));

export type TaskTemplateInput = z.infer<typeof taskTemplateSchema>;
export type TaskListQuery   = z.infer<typeof taskListQuerySchema>;
export type CreateTaskInput = z.infer<typeof createTaskSchema>;
export type CreateTasksInput = z.infer<typeof createTasksSchema>;
export type UpdateTaskInput = z.infer<typeof updateTaskSchema>;
export type TaskAssignment  = z.infer<typeof assignment>;
