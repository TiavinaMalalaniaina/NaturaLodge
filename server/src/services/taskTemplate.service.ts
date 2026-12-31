import { Prisma, TaskFrequency } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { businessDateOf, fromDbDate, toDbDate } from '../lib/businessDay';
import { localTimeOf } from '../lib/taskDue';
import { NotFoundError } from '../errors/AppError';
import { TaskTemplateInput } from '../validation/task.schema';
import { assertRoom, createOccurrence, resolveAssignment } from './task.service';

// Tâches récurrentes (docs/conception/TACHES_LOT3.md). Modifier ou suspendre un modèle ne change
// jamais les tâches déjà créées.

const include = {
  assignee:     { select: { id: true, name: true, status: true } },
  assignedRole: { select: { id: true, name: true } },
  room:         { select: { id: true, number: true } },
} satisfies Prisma.TaskTemplateInclude;

type TemplateRow = Prisma.TaskTemplateGetPayload<{ include: typeof include }>;

const serialize = ({ assignee, startsOn, ...rest }: TemplateRow) => ({
  ...rest,
  startsOn: fromDbDate(startsOn),
  assignee: assignee && { id: assignee.id, name: assignee.name, isActive: assignee.status !== 'INACTIVE' },
});

export function occursOn(template: { frequency: TaskFrequency; weekdays: number[]; monthDay: number | null }, day: string): boolean {
  const date = toDbDate(day);
  switch (template.frequency) {
    case 'DAILY':   return true;
    case 'WEEKLY':  return template.weekdays.includes(date.getUTCDay() || 7);
    case 'MONTHLY': {
      const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      return template.monthDay !== null && date.getUTCDate() === Math.min(template.monthDay, lastDay);
    }
  }
}

// Heure du jour déjà passée : commencer demain plutôt que créer une tâche en retard dès sa création.
function firstDay(dueTime: string | null, now = new Date()): Date {
  const today = toDbDate(businessDateOf(now));
  return dueTime && dueTime < localTimeOf(now) ? new Date(today.getTime() + 86_400_000) : today;
}

export async function list() {
  const rows = await prisma.taskTemplate.findMany({ include, orderBy: [{ isActive: 'desc' }, { dueTime: { sort: 'asc', nulls: 'last' } }, { title: 'asc' }] });
  return rows.map(serialize);
}

export async function get(id: string) {
  const row = await prisma.taskTemplate.findUnique({ where: { id }, include });
  if (!row) throw new NotFoundError('Tâche récurrente');
  return serialize(row);
}

async function toData(tx: Prisma.TransactionClient, { assignment, ...fields }: TaskTemplateInput) {
  await assertRoom(tx, fields.roomId);
  const { assigneeId, assignedRoleId } = await resolveAssignment(tx, assignment);
  return { ...fields, assigneeId, assignedRoleId };
}

async function lockTemplate(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "TaskTemplate" WHERE "id" = ${id} FOR UPDATE`;
  const template = await tx.taskTemplate.findUnique({ where: { id } });
  if (!template) throw new NotFoundError('Tâche récurrente');
  return template;
}

export async function create(input: TaskTemplateInput, userId: string) {
  const { id } = await prisma.$transaction(async tx => tx.taskTemplate.create({
    data: { ...(await toData(tx, input)), startsOn: firstDay(input.dueTime), createdById: userId }, select: { id: true },
  }));
  await generateDueTasks();
  return get(id);
}

export async function update(id: string, input: TaskTemplateInput) {
  await prisma.$transaction(async (tx) => {
    const before = await lockTemplate(tx, id);
    const rescheduled = before.frequency !== input.frequency || before.dueTime !== input.dueTime
      || before.monthDay !== input.monthDay || before.weekdays.join() !== input.weekdays.join();
    await tx.taskTemplate.update({ where: { id }, data: { ...(await toData(tx, input)), ...(rescheduled ? { startsOn: firstDay(input.dueTime) } : {}) } });
  });
  await generateDueTasks();
  return get(id);
}

export async function setActive(id: string, isActive: boolean) {
  await prisma.$transaction(async (tx) => {
    const before = await lockTemplate(tx, id);
    if (before.isActive === isActive) return;
    await tx.taskTemplate.update({ where: { id }, data: { isActive, ...(isActive ? { startsOn: firstDay(before.dueTime) } : {}) } });
  });
  await generateDueTasks();
  return get(id);
}

export async function remove(id: string): Promise<void> {
  await prisma.taskTemplate.delete({ where: { id } });
}

// Seule la journée en cours est créée : un arrêt de plusieurs jours ne se rattrape pas. Le verrou
// évite les doublons entre deux passages ou deux instances, la contrainte unique les interdit.
export async function generateDueTasks(now = new Date()): Promise<void> {
  const day = businessDateOf(now);
  const pending = {
    isActive: true, startsOn: { lte: toDbDate(day) }, tasks: { none: { occurrenceDate: toDbDate(day) } },
  } satisfies Prisma.TaskTemplateWhereInput;
  const templates = await prisma.taskTemplate.findMany({ where: pending });
  for (const { id } of templates.filter(t => occursOn(t, day))) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "TaskTemplate" WHERE "id" = ${id} FOR UPDATE`;
        const template = await tx.taskTemplate.findFirst({ where: { id, ...pending } });
        if (template && occursOn(template, day)) await createOccurrence(tx, template, day);
      });
    } catch (error) {
      // Un modèle en échec ne prive pas l'hôtel des autres tâches du jour.
      logger.error({ err: error, templateId: id }, 'Création de la tâche récurrente impossible');
    }
  }
}
