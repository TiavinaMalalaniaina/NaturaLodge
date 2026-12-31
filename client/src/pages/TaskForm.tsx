import React, { useState } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { addDaysToLocalStr, todayLocalStr } from '../lib/format';
import { Task } from '../api/tasks';
import { useCreateTask, useCreateTasks, useTask, useUpdateTask } from '../hooks/useTasks';
import { useRooms } from '../hooks/useRooms';
import { AutoTextarea } from '../components/AutoTextarea';
import { PageError, PageLoader } from '../components/QueryLoader';
import { SearchSelect } from '../components/SearchSelect';
import { ErrorNote, taskErrorMessage } from '../components/tasks/TaskBits';
import { assignmentValue, parseAssignment, useAssigneeOptions } from '../components/tasks/assignment';

const INPUT = 'w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-50';
const LABEL = 'text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 block mb-1.5';
const MAX_TITLE = 120;
const MAX_TASKS = 50;
const TITLES_HINT_ID = 'task-titles-hint';
const TASKS_PATH = '/tasks';

// Un titre par ligne ; les puces d'une liste collée depuis un message sont retirées.
const parseTitles = (text: string) => text.split('\n').map(line => line.replace(/^\s*[-•*]\s+/, '').trim()).filter(Boolean);

// Valeurs lues une fois au montage : un rechargement de la tâche n'écrase pas la saisie.
const TaskFormFields: React.FC<{ task?: Task }> = ({ task }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateTask();
  const createMany = useCreateTasks();
  const update = useUpdateTask();
  const options = useAssigneeOptions(true);
  const { data: rooms = [] } = useRooms();

  const [initialAssignment] = useState(() => (task ? assignmentValue(task) : ''));
  const [multiple, setMultiple] = useState(false);
  const [title, setTitle] = useState(task?.title ?? '');
  const [lines, setLines] = useState('');
  const [description, setDescription] = useState(task?.description ?? '');
  const [assignment, setAssignment] = useState(initialAssignment);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [dueTime, setDueTime] = useState(task?.dueTime ?? '');
  const [urgent, setUrgent] = useState(task?.priority === 'urgent');
  const [roomId, setRoomId] = useState(task?.room?.id ?? '');
  const [showMore, setShowMore] = useState(!!task && !!(task.room || task.description));
  const [error, setError] = useState('');

  // Une personne devenue inactive n'est plus proposée, mais reste affichée sur sa tâche.
  const allOptions = initialAssignment && !options.some(o => o.value === initialAssignment)
    ? [{ value: initialAssignment, label: task?.assignee?.name ?? task?.assignedRole?.name ?? '' }, ...options]
    : options;

  const today = todayLocalStr();
  const tomorrow = addDaysToLocalStr(today, 1);
  const isPending = create.isPending || createMany.isPending || update.isPending;

  const titles = multiple ? parseTitles(lines) : [];
  const tooLong = titles.find(line => line.length > MAX_TITLE);
  const linesError = titles.length > MAX_TASKS ? t('tasks.form.tooMany', { max: MAX_TASKS })
    : tooLong ? t('tasks.form.tooLong', { max: MAX_TITLE, title: `${tooLong.slice(0, 40)}…` }) : '';
  const canSubmit = !isPending && (multiple ? titles.length > 0 && !linesError : !!title.trim());

  // Ce qui est déjà saisi suit d'un mode à l'autre.
  const switchMode = (next: boolean) => {
    if (next === multiple) return;
    if (next && !lines.trim()) setLines(title);
    if (!next && !title.trim()) setTitle((parseTitles(lines)[0] ?? '').slice(0, MAX_TITLE));
    setMultiple(next);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError('');
    const fields = {
      description: description.trim(), priority: urgent ? 'urgent' as const : 'normal' as const,
      dueDate: dueDate || null, dueTime: dueDate && dueTime ? dueTime : null, roomId: roomId || null,
    };
    const target = parseAssignment(assignment);
    const callbacks = {
      onSuccess: () => navigate(task ? `/tasks/${task.id}` : '/tasks', { replace: true }),
      onError:   (err: unknown) => setError(taskErrorMessage(err, t)),
    };
    if (multiple) { createMany.mutate({ ...fields, titles, assignment: target }, callbacks); return; }
    const named = { ...fields, title: title.trim() };
    if (!task) { create.mutate({ ...named, assignment: target }, callbacks); return; }
    // Attribution envoyée seulement si on l'a changée ici : sinon on déferait une prise en charge survenue entre-temps.
    update.mutate({ id: task.id, payload: assignment === initialAssignment ? named : { ...named, assignment: target } }, callbacks);
  };

  const dateChip = (value: string, label: string) => (
    <button type="button" onClick={() => setDueDate(value)} aria-pressed={dueDate === value}
      className={cn('min-h-11 px-2 rounded-xl text-xs font-bold border transition-colors',
        dueDate === value ? 'bg-primary text-white border-primary' : 'bg-white text-on-surface-variant border-stone-200')}>
      {label}
    </button>
  );

  return (
    <form onSubmit={submit} className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-8 space-y-4">
      {!task && (
        <div role="group" aria-label={t('tasks.new')} className="grid grid-cols-2 gap-1 p-1 bg-stone-100 rounded-xl">
          {[false, true].map(mode => (
            <button key={String(mode)} type="button" onClick={() => switchMode(mode)} aria-pressed={multiple === mode}
              className={cn('min-h-11 rounded-lg text-xs font-bold transition-colors', multiple === mode ? 'bg-white text-primary shadow-sm' : 'text-on-surface-variant/70')}>
              {mode ? t('tasks.form.modeMultiple') : t('tasks.form.modeSingle')}
            </button>
          ))}
        </div>
      )}

      {multiple ? (
        <div>
          <label htmlFor="task-titles" className={LABEL}>{t('tasks.form.titles')}</label>
          <AutoTextarea id="task-titles" rows={3} value={lines} onChange={e => setLines(e.target.value)} placeholder={t('tasks.form.titlesPlaceholder')}
            aria-describedby={TITLES_HINT_ID} aria-invalid={!!linesError} className={INPUT} />
          <p id={TITLES_HINT_ID} className={cn('mt-1.5 text-xs', linesError ? 'text-red-600' : 'text-on-surface-variant/70')}>
            {linesError || t('tasks.form.sharedHint')}
          </p>
        </div>
      ) : (
        <div>
          <label htmlFor="task-title" className={LABEL}>{t('tasks.form.title')}</label>
          <input id="task-title" required maxLength={MAX_TITLE} value={title} onChange={e => setTitle(e.target.value)} placeholder={t('tasks.form.titlePlaceholder')} className={INPUT} />
        </div>
      )}

      <div>
        <label htmlFor="task-assignee" className={LABEL}>{t('tasks.form.assignee')}</label>
        <SearchSelect id="task-assignee" options={allOptions} value={assignment} onChange={setAssignment}
          placeholder={t('tasks.form.assigneePlaceholder')} emptyText={t('tasks.form.assigneeEmpty')} clearLabel={t('tasks.form.clearAssignee')} />
        {task?.status === 'in_progress' && assignment !== initialAssignment && (
          <p className="mt-1.5 text-xs text-amber-700">{t('tasks.form.reassignHint')}</p>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor="task-due" className={LABEL}>{t('tasks.form.due')}</label>
        <div className="grid grid-cols-3 gap-2">
          {dateChip('', t('tasks.form.noDate'))}
          {dateChip(today, t('tasks.today'))}
          {dateChip(tomorrow, t('tasks.tomorrow'))}
        </div>
        <div className={cn('grid gap-2', dueDate && 'grid-cols-[3fr_2fr]')}>
          <input id="task-due" type="date" value={dueDate} onChange={e => setDueDate(e.target.value)} className={cn(INPUT, 'min-w-0 px-3 py-2 min-h-11')} />
          {dueDate && <input type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} aria-label={t('tasks.form.time')} title={t('tasks.form.time')} className={cn(INPUT, 'min-w-0 px-3 py-2 min-h-11')} />}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <label className="flex items-center gap-3 min-h-11 text-sm text-on-surface cursor-pointer">
          <input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} className="w-5 h-5 accent-red-600" />
          {t('tasks.form.urgent')}
        </label>
        <button type="button" onClick={() => setShowMore(v => !v)} aria-expanded={showMore} aria-controls="task-more"
          className="flex items-center gap-1.5 min-h-11 text-xs font-bold text-primary">
          {t('tasks.form.more')} <ChevronDown aria-hidden className={cn('w-4 h-4 transition-transform', showMore && 'rotate-180')} />
        </button>
      </div>

      {showMore && (
        <div id="task-more" className="space-y-4">
          {rooms.length > 0 && task?.kind !== 'CLEANING' && (
            <div>
              <label htmlFor="task-room" className={LABEL}>{t('tasks.form.room')}</label>
              <SearchSelect id="task-room" options={rooms.map(r => ({ value: r.id, label: r.number, hint: r.type }))} value={roomId} onChange={setRoomId}
                placeholder={t('tasks.form.roomPlaceholder')} emptyText={t('tasks.form.roomEmpty')} clearLabel={t('tasks.form.clearRoom')} />
            </div>
          )}
          <div>
            <label htmlFor="task-description" className={LABEL}>{t('tasks.form.description')}</label>
            <AutoTextarea id="task-description" rows={2} maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} className={INPUT} />
          </div>
        </div>
      )}

      <ErrorNote message={error} />
      <button type="submit" disabled={!canSubmit}
        className="w-full min-h-12 bg-zinc-900 text-white rounded-xl font-bold text-[11px] tracking-[0.2em] uppercase hover:bg-black transition-colors disabled:opacity-50">
        {isPending ? t('common.saving') : task ? t('common.save') : multiple && titles.length > 0 ? t('tasks.form.createCount', { count: titles.length }) : t('tasks.form.create')}
      </button>
    </form>
  );
};

export const FormPage: React.FC<{ title: string; backTo: string; children: React.ReactNode }> = ({ title, backTo, children }) => {
  const { t } = useTranslation();
  return (
    <div className="max-w-xl space-y-4 sm:pb-12">
      <div className="flex items-center gap-2">
        <Link to={backTo} aria-label={t('common.back')} className="flex items-center justify-center w-11 h-11 -ml-3 rounded-full text-on-surface-variant/70 hover:bg-stone-100">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h2 className="font-display italic text-3xl text-primary leading-none">{title}</h2>
      </div>
      {children}
    </div>
  );
};

export const NewTask: React.FC = () => {
  const { t } = useTranslation();
  return <FormPage title={t('tasks.form.createTitle')} backTo={TASKS_PATH}><TaskFormFields /></FormPage>;
};

export const EditTask: React.FC = () => {
  const { t } = useTranslation();
  const { id = '' } = useParams<{ id: string }>();
  const { data: task, isLoading } = useTask(id);
  if (isLoading) return <PageLoader />;
  if (!task) return <PageError />;
  // Terminée ou annulée : plus modifiable, la fiche dit pourquoi.
  if (!task.actions.includes('edit')) return <Navigate to={`/tasks/${id}`} replace />;
  return <FormPage title={t('tasks.form.editTitle')} backTo={`/tasks/${id}`}><TaskFormFields key={id} task={task} /></FormPage>;
};
