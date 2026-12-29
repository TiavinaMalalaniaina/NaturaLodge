import React, { useState } from 'react';
import { ArrowLeft, Pencil } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { TaskEvent } from '../api/tasks';
import { useTask, useTaskAction } from '../hooks/useTasks';
import { formatDateTime, todayLocalStr } from '../lib/format';
import { PageError, PageLoader } from '../components/QueryLoader';
import { DETAIL_ACTIONS, TaskActions } from '../components/tasks/TaskActions';
import { ErrorNote, TaskAssigneeLabel, TaskDue, TaskStatusBadge, UrgentBadge, taskErrorMessage } from '../components/tasks/TaskBits';

function eventText(event: TaskEvent, t: TFunction): string {
  const name = event.author?.name ?? t('tasks.unknownAuthor');
  const to = event.details?.to;
  switch (event.type) {
    case 'created':   return to ? t('tasks.event.createdFor', { name, to }) : t('tasks.event.created', { name });
    case 'assigned':  return to ? t('tasks.event.assigned', { name, to }) : t('tasks.event.unassigned', { name });
    case 'updated':   return t('tasks.event.updated', { name, fields: (event.details?.fields ?? []).map(f => t(`tasks.field.${f}`)).join(', ') });
    case 'completed': return t(event.details?.onBehalf ? 'tasks.event.completedOnBehalf' : 'tasks.event.completed', { name });
    default:          return t(`tasks.event.${event.type}`, { name });
  }
}

export const TaskDetail: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { data: task, isLoading, error: loadError } = useTask(id);
  const comment = useTaskAction();
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  const back = (
    <Link to="/tasks" className="inline-flex items-center gap-2 min-h-11 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 hover:text-primary">
      <ArrowLeft className="w-4 h-4" /> {t('tasks.back')}
    </Link>
  );

  if (isLoading) return <PageLoader />;
  if (!task) {
    const notFound = isAxiosError(loadError) && loadError.response?.status === 404;
    return <div>{back}{notFound ? <p className="py-16 text-center text-sm text-on-surface-variant/70">{t('tasks.notFound')}</p> : <PageError />}</div>;
  }

  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || comment.isPending) return;
    setError('');
    comment.mutate({ id: task.id, action: 'comments', body: { comment: text.trim() } }, {
      onSuccess: () => setText(''),
      onError:   err => setError(taskErrorMessage(err, t)),
    });
  };

  const canEdit = task.actions.includes('edit');
  const facts: [string, React.ReactNode][] = [
    [t('tasks.column.assignee'), <TaskAssigneeLabel task={task} />],
    [t('tasks.column.due'), <TaskDue task={task} today={todayLocalStr()} />],
    ...(task.room ? [[t('tasks.column.room'), task.room.number] as [string, React.ReactNode]] : []),
  ];

  return (
    <div className="space-y-6 pb-12 max-w-2xl">
      {back}

      <div className="bg-white rounded-3xl border border-stone-200 p-5 sm:p-8 space-y-6">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <TaskStatusBadge status={task.status} />
            {task.priority === 'urgent' && <UrgentBadge />}
          </div>
          <h2 className="font-display italic text-3xl text-primary break-words">{task.title}</h2>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/50">{label}</dt>
              <dd className="mt-1 text-sm text-on-surface break-words">{value}</dd>
            </div>
          ))}
        </dl>

        {task.description && <p className="text-sm text-on-surface whitespace-pre-wrap break-words">{task.description}</p>}

        <TaskActions task={task} show={DETAIL_ACTIONS} />
        {canEdit && (
          <Link to={`/tasks/${task.id}/edit`} className="inline-flex items-center gap-2 min-h-11 text-[11px] font-bold uppercase tracking-widest text-primary">
            <Pencil className="w-4 h-4" /> {t('tasks.action.edit')}
          </Link>
        )}
      </div>

      <section className="space-y-4">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">{t('tasks.history')}</h3>
        <ol className="border-l-2 border-stone-200 pl-5 space-y-4">
          {task.events.map(event => (
            <li key={event.id}>
              <p className="text-[10px] text-on-surface-variant/60 tabular-nums">{formatDateTime(event.createdAt)}</p>
              <p className="text-sm text-on-surface break-words">{eventText(event, t)}</p>
              {event.comment && <p className="mt-1 px-3 py-2 bg-stone-100 rounded-xl text-sm whitespace-pre-wrap break-words">{event.comment}</p>}
            </li>
          ))}
        </ol>

        <ErrorNote message={error} />
        <form onSubmit={send} className="flex gap-2">
          <input type="text" maxLength={1000} value={text} onChange={e => setText(e.target.value)} placeholder={t('tasks.addComment')} aria-label={t('tasks.addComment')}
            className="flex-1 min-w-0 px-4 min-h-11 bg-white border border-stone-200 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          <button type="submit" disabled={!text.trim() || comment.isPending} className="px-4 min-h-11 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-widest disabled:opacity-40">
            {t('tasks.send')}
          </button>
        </form>
      </section>
    </div>
  );
};
