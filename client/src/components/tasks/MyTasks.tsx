import React, { useState } from 'react';
import { ListTodo } from 'lucide-react';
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

type Group = 'overdue' | 'today' | 'upcoming' | 'undated' | 'done';
const GROUP_KEYS: Group[] = ['overdue', 'today', 'upcoming', 'undated', 'done'];

export const MyTasks: React.FC = () => {
  const { t } = useTranslation();
  const { data, isLoading } = useMyTasks();
  const [chosen, setChosen] = useState<Group | null>(null);
  const [error, setError] = useState('');
  if (isLoading) return <PageLoader />;
  if (!data) return <PageError />;

  const { today, open, doneToday } = data;
  const onTime = open.filter(task => !task.isOverdue);
  const groups: Record<Group, Task[]> = {
    overdue:  open.filter(task => task.isOverdue),
    today:    onTime.filter(task => task.dueDate === today),
    upcoming: onTime.filter(task => task.dueDate && task.dueDate > today),
    undated:  onTime.filter(task => !task.dueDate),
    done:     doneToday,
  };
  // Sans choix : le plus pressant d'abord. Le retard vidé, on passe tout seul à aujourd'hui.
  const active = chosen ?? GROUP_KEYS.find(key => key !== 'done' && groups[key].length > 0) ?? 'today';
  const tasks = groups[active];

  return (
    <div className="space-y-5 max-w-2xl">
      <div role="group" aria-label={t('tasks.mine')} className="flex gap-0.5 sm:gap-1 p-1 bg-white border border-stone-200 rounded-2xl">
        {GROUP_KEYS.map(key => {
          const count = groups[key].length;
          const isActive = key === active;
          const isLate = key === 'overdue' && count > 0;
          return (
            <button key={key} type="button" onClick={() => { setChosen(key); setError(''); }} aria-pressed={isActive}
              className={cn('flex-auto min-w-0 min-h-16 px-0.5 py-2 rounded-xl flex flex-col items-center justify-center gap-0.5 transition-colors',
                isActive ? (isLate ? 'bg-red-600 text-white' : 'bg-primary text-white')
                  : isLate ? 'text-red-600 hover:bg-red-50'
                  : count > 0 ? 'text-on-surface hover:bg-stone-50' : 'text-on-surface-variant/60 hover:bg-stone-50')}>
              <span className="text-xl font-bold leading-tight">{count}</span>
              <span className="max-w-full text-[11px] sm:text-xs font-semibold leading-tight text-center break-words">{t(`tasks.section.${key}`)}</span>
            </button>
          );
        })}
      </div>

      <ErrorNote message={error} />
      {tasks.length > 0 ? (
        <ul className="space-y-3">{tasks.map(task => <TaskCard key={task.id} task={task} today={today} onError={setError} />)}</ul>
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center">
          <ListTodo className="w-10 h-10 text-on-surface-variant/20 mx-auto mb-4 stroke-1" />
          <p className="text-sm font-medium text-on-surface-variant/70">{open.length === 0 && active !== 'done' ? t('tasks.emptyMine') : t('tasks.emptyGroup')}</p>
        </div>
      )}
    </div>
  );
};
