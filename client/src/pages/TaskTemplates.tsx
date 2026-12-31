import React, { useState } from 'react';
import { ArrowLeft, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { weekdayLong } from '../lib/weekdays';
import { TaskTemplate } from '../api/taskTemplates';
import { useDeleteTaskTemplate, useSetTaskTemplateActive, useTaskTemplates } from '../hooks/useTaskTemplates';
import { ConfirmModal } from '../components/ConfirmModal';
import { PageError, PageLoader } from '../components/QueryLoader';
import { ErrorNote, TaskAssigneeLabel, UrgentBadge, taskErrorMessage } from '../components/tasks/TaskBits';

const ICON_BUTTON = 'flex items-center justify-center w-11 h-11 rounded-full text-on-surface-variant/70 hover:bg-stone-100 disabled:opacity-40';

const Schedule: React.FC<{ template: TaskTemplate }> = ({ template }) => {
  const { t, i18n } = useTranslation();
  const rhythm = template.frequency === 'daily' ? t('taskTemplates.daily')
    : template.frequency === 'monthly' ? t('taskTemplates.monthlyOn', { day: template.monthDay })
    : template.weekdays.map(day => weekdayLong(day, i18n.language)).join(', ');
  return <>{rhythm}{template.dueTime && <>, {t('taskTemplates.before', { time: template.dueTime })}</>}</>;
};

export const TaskTemplates: React.FC = () => {
  const { t } = useTranslation();
  const { data: templates, isLoading } = useTaskTemplates();
  const setActive = useSetTaskTemplateActive();
  const remove = useDeleteTaskTemplate();
  const [toDelete, setToDelete] = useState<TaskTemplate | null>(null);
  const [error, setError] = useState('');

  if (isLoading) return <PageLoader />;
  if (!templates) return <PageError />;

  const onError = (err: unknown) => setError(taskErrorMessage(err, t));
  const confirmDelete = () => {
    if (!toDelete) return;
    setError('');
    remove.mutate(toDelete.id, { onError, onSettled: () => setToDelete(null) });
  };

  return (
    <div className="space-y-6 pb-12 max-w-3xl">
      <Link to="/tasks" className="inline-flex items-center gap-2 min-h-11 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 hover:text-primary">
        <ArrowLeft className="w-4 h-4" /> {t('tasks.back')}
      </Link>
      <div className="flex flex-wrap justify-between items-end gap-4">
        <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('taskTemplates.title')}</h2>
        <Link to="/tasks/recurring/new"
          className="flex items-center gap-2 px-5 min-h-11 bg-zinc-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-black transition-colors">
          <Plus className="w-4 h-4" /> {t('taskTemplates.new')}
        </Link>
      </div>
      <p className="text-sm text-on-surface-variant/70">{t('taskTemplates.hint')}</p>
      <ErrorNote message={error} />

      {templates.length === 0 ? (
        <p className="bg-white rounded-3xl border border-stone-200 p-12 text-center text-sm text-on-surface-variant/70">{t('taskTemplates.empty')}</p>
      ) : (
        <ul className="space-y-3">
          {templates.map(template => (
            <li key={template.id} className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className={cn('min-w-0 flex-1 basis-56 space-y-1', !template.isActive && 'opacity-60')}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="text-base font-bold text-on-surface break-words min-w-0">{template.title}</span>
                  {template.priority === 'urgent' && <UrgentBadge />}
                  {!template.isActive && <span className="px-2.5 py-1 rounded-full bg-stone-100 text-[9px] font-bold uppercase tracking-widest">{t('taskTemplates.paused')}</span>}
                </p>
                <p className="text-sm text-on-surface-variant"><Schedule template={template} /></p>
                <p className="text-xs text-on-surface-variant/70">
                  <TaskAssigneeLabel task={template} />
                  {template.room && <> · {t('tasks.roomNumber', { number: template.room.number })}</>}
                  {template.checklist.length > 0 && <> · {t('taskTemplates.checklistCount', { count: template.checklist.length })}</>}
                </p>
              </div>
              <div className="flex">
                <button type="button" disabled={setActive.isPending} className={ICON_BUTTON}
                  title={t(template.isActive ? 'taskTemplates.pause' : 'taskTemplates.resume')}
                  aria-label={`${t(template.isActive ? 'taskTemplates.pause' : 'taskTemplates.resume')} — ${template.title}`}
                  onClick={() => { setError(''); setActive.mutate({ id: template.id, isActive: !template.isActive }, { onError }); }}>
                  {template.isActive ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>
                <Link to={`/tasks/recurring/${template.id}`} title={t('tasks.action.edit')} aria-label={`${t('tasks.action.edit')} — ${template.title}`} className={ICON_BUTTON}>
                  <Pencil className="w-4 h-4" />
                </Link>
                <button type="button" onClick={() => setToDelete(template)} title={t('taskTemplates.delete')} aria-label={`${t('taskTemplates.delete')} — ${template.title}`}
                  className={cn(ICON_BUTTON, 'hover:text-red-600')}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ConfirmModal isOpen={!!toDelete} onClose={() => setToDelete(null)} onConfirm={confirmDelete}
        title={t('taskTemplates.deleteTitle')} message={t('taskTemplates.deleteMessage')} confirmLabel={t('taskTemplates.delete')}
        cancelLabel={t('common.back')} isPending={remove.isPending} />
    </div>
  );
};
