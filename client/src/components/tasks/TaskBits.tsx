import React from 'react';
import { AlertCircle } from 'lucide-react';
import { isAxiosError } from 'axios';
import { useTranslation } from 'react-i18next';
import { TFunction } from 'i18next';
import { cn } from '../../lib/utils';
import { getApiErrorMessage } from '../../lib/apiError';
import { addDaysToLocalStr, formatDate } from '../../lib/format';
import { Task, TaskStatus } from '../../api/tasks';

const BADGE = 'shrink-0 px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-widest whitespace-nowrap';

const STATUS_CLASS: Record<TaskStatus, string> = {
  todo:        'bg-stone-100 text-on-surface-variant/70',
  in_progress: 'bg-sky-100 text-sky-800',
  done:        'bg-emerald-100 text-emerald-800',
  cancelled:   'bg-stone-100 text-on-surface-variant/50 line-through',
};

export const TaskStatusBadge: React.FC<{ status: TaskStatus }> = ({ status }) => {
  const { t } = useTranslation();
  return <span className={cn(BADGE, STATUS_CLASS[status])}>{t(`tasks.status.${status}`)}</span>;
};

export const UrgentBadge: React.FC = () => {
  const { t } = useTranslation();
  return <span className={cn(BADGE, 'bg-red-100 text-red-700')}>{t('tasks.urgent')}</span>;
};

function dueText(task: Task, today: string, t: TFunction): string {
  if (!task.dueDate) return t('tasks.noDue');
  const date = task.dueDate === today ? t('tasks.today')
    : task.dueDate === addDaysToLocalStr(today, 1)  ? t('tasks.tomorrow')
    : task.dueDate === addDaysToLocalStr(today, -1) ? t('tasks.yesterday')
    : formatDate(task.dueDate);
  return task.dueTime ? t('tasks.beforeTime', { date, time: task.dueTime }) : date;
}

export const TaskDue: React.FC<{ task: Task; today: string }> = ({ task, today }) => {
  const { t } = useTranslation();
  return (
    <span className={cn(task.isOverdue && 'font-bold text-red-600')}>
      {task.isOverdue && <span className="sr-only">{t('tasks.overdue')} : </span>}
      {dueText(task, today, t)}
    </span>
  );
};

export const TaskAssigneeLabel: React.FC<{ task: Pick<Task, 'assignee' | 'assignedRole'> }> = ({ task }) => {
  const { t } = useTranslation();
  if (task.assignee) {
    return <>{task.assignee.name}{!task.assignee.isActive && <span className="text-amber-700"> ({t('tasks.inactive')})</span>}</>;
  }
  if (task.assignedRole) return <>{task.assignedRole.name}</>;
  return <span className="text-amber-700">{t('tasks.unassigned')}</span>;
};

// Sans réponse du serveur, rien n'est enregistré : le dire plutôt qu'afficher une erreur vague.
export function taskErrorMessage(err: unknown, t: TFunction): string {
  if (isAxiosError(err) && !err.response) return t('tasks.offline');
  return getApiErrorMessage(err, t('common.error'));
}

export const ErrorNote: React.FC<{ message: string }> = ({ message }) => !message ? null : (
  <div role="alert" className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-xl text-red-600">
    <AlertCircle className="w-4 h-4 shrink-0" />
    <p className="text-xs font-medium">{message}</p>
  </div>
);
