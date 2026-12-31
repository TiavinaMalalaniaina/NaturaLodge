import { Prisma, TaskStatus } from '@prisma/client';
import { HOTEL_TIME_ZONE, businessDateOf, fromDbDate, toDbDate } from './businessDay';

export const OPEN_TASK_STATUSES: TaskStatus[] = ['TODO', 'IN_PROGRESS'];

// Heure locale de l'hôtel, « HH:mm » : se compare comme une chaîne.
export function localTimeOf(instant: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: HOTEL_TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(instant);
}

// Sans heure, une tâche n'est en retard que le lendemain de son échéance.
export function isOverdue(task: { status: TaskStatus; dueDate: Date | null; dueTime: string | null }, now = new Date()): boolean {
  if (!task.dueDate || !OPEN_TASK_STATUSES.includes(task.status)) return false;
  const due = fromDbDate(task.dueDate);
  const today = businessDateOf(now);
  if (due !== today) return due < today;
  return task.dueTime !== null && task.dueTime < localTimeOf(now);
}

// Même règle que isOverdue, pour filtrer en base.
export function overdueWhere(now = new Date()): Prisma.TaskWhereInput {
  const today = toDbDate(businessDateOf(now));
  return {
    status: { in: OPEN_TASK_STATUSES },
    OR: [{ dueDate: { lt: today } }, { dueDate: today, dueTime: { lt: localTimeOf(now) } }],
  };
}
