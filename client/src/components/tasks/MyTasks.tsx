import React, { useState } from 'react';
import { ChevronDown, ListTodo } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { Task } from '../../api/tasks';
import { useMyTasks } from '../../hooks/useTasks';
import { PageError, PageLoader } from '../QueryLoader';
import { CARD_ACTIONS, TEAM_CARD_ACTIONS, TaskActions } from './TaskActions';
import { ErrorNote, TaskDue, TaskStatusBadge, UrgentBadge } from './TaskBits';

interface CardProps { today: string; onError: (message: string) => void }

const TaskCard: React.FC<CardProps & { task: Task }> = ({ task, today, onError }) => {
  const { t } = useTranslation();
  const isTeamTask = !task.assignee && task.assignedRole;
  return (
    <li className={cn('bg-white rounded-2xl border p-4 space-y-3', task.isOverdue ? 'border-red-200' : 'border-stone-200')}>
      <Link to={`/tasks/${task.id}`} className="block space-y-1.5">
        {(task.priority === 'urgent' || task.status === 'in_progress') && (
          <span className="flex flex-wrap gap-2">
            {task.priority === 'urgent' && <UrgentBadge />}
            {task.status === 'in_progress' && <TaskStatusBadge status={task.status} />}
          </span>
        )}
        <span className="block text-base font-bold text-on-surface break-words">{task.title}</span>
        <span className="block text-xs text-on-surface-variant/70">
          {task.room && <>{t('tasks.roomNumber', { number: task.room.number })} · </>}
          <TaskDue task={task} today={today} />
          {isTeamTask && <> · {t('tasks.forTeam')}</>}
        </span>
      </Link>
      <TaskActions task={task} show={isTeamTask ? TEAM_CARD_ACTIONS : CARD_ACTIONS} onError={onError} />
    </li>
  );
};

const Section: React.FC<CardProps & { title: string; tasks: Task[]; collapsed?: boolean }> = ({ title, tasks, collapsed, ...card }) => {
  if (!tasks.length) return null;
  const heading = 'text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60';
  const list = <ul className="space-y-3 mt-3">{tasks.map(task => <TaskCard key={task.id} task={task} {...card} />)}</ul>;
  return collapsed ? (
    <details className="group">
      <summary className={cn(heading, 'min-h-11 flex items-center gap-2 cursor-pointer')}>
        {title} ({tasks.length})
        <ChevronDown aria-hidden className="w-4 h-4 transition-transform group-open:rotate-180" />
      </summary>
      {list}
    </details>
  ) : <section><h3 className={heading}>{title}</h3>{list}</section>;
};

export const MyTasks: React.FC = () => {
  const { t } = useTranslation();
  const { data, isLoading } = useMyTasks();
  const [error, setError] = useState('');
  if (isLoading) return <PageLoader />;
  if (!data) return <PageError />;

  const { today, open, doneToday } = data;
  const card = { today, onError: setError };
  const overdue  = open.filter(task => task.isOverdue);
  const onTime   = open.filter(task => !task.isOverdue);

  return (
    <div className="space-y-6 max-w-2xl">
      <ErrorNote message={error} />
      {open.length > 0 ? (
        <p className="text-sm text-on-surface-variant/70">
          {t('tasks.openCount', { count: open.length })}
          {overdue.length > 0 && <span className="text-red-600 font-bold"> · {t('tasks.overdueCount', { count: overdue.length })}</span>}
        </p>
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center">
          <ListTodo className="w-10 h-10 text-on-surface-variant/20 mx-auto mb-4 stroke-1" />
          <p className="text-sm font-medium text-on-surface-variant/60">{t('tasks.emptyMine')}</p>
        </div>
      )}
      <Section title={t('tasks.section.overdue')} {...card} tasks={overdue} />
      <Section title={t('tasks.section.today')} {...card} tasks={onTime.filter(task => task.dueDate === today)} />
      <Section title={t('tasks.section.undated')} {...card} tasks={onTime.filter(task => !task.dueDate)} />
      <Section title={t('tasks.section.upcoming')} {...card} tasks={onTime.filter(task => task.dueDate && task.dueDate > today)} collapsed />
      <Section title={t('tasks.section.done')} {...card} tasks={doneToday} collapsed />
    </div>
  );
};
