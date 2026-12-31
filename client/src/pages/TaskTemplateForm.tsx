import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { WEEKDAYS, weekdayLong, weekdayShort } from '../lib/weekdays';
import { TaskFrequency, TaskTemplate } from '../api/taskTemplates';
import { useSaveTaskTemplate, useTaskTemplate, useTemplateAssignees } from '../hooks/useTaskTemplates';
import { useRooms } from '../hooks/useRooms';
import { AutoTextarea } from '../components/AutoTextarea';
import { PageError, PageLoader } from '../components/QueryLoader';
import { SearchSelect } from '../components/SearchSelect';
import { ErrorNote, taskErrorMessage } from '../components/tasks/TaskBits';
import { assignmentValue, parseAssignment, useOptionsOf } from '../components/tasks/assignment';
import { FormPage } from './TaskForm';

const INPUT = 'w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none';
const LABEL = 'text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 block mb-1.5';
const CHIP = 'min-h-11 px-2 rounded-xl text-xs font-bold border transition-colors';
const chip = (active: boolean) => cn(CHIP, active ? 'bg-primary text-white border-primary' : 'bg-white text-on-surface-variant border-stone-200');
const FREQUENCIES: TaskFrequency[] = ['daily', 'weekly', 'monthly'];
const MAX_TITLE = 120;
const MAX_ITEMS = 30;
const CHECKLIST_HINT_ID = 'template-checklist-hint';
const LIST_PATH = '/tasks/recurring';

const Fields: React.FC<{ template?: TaskTemplate }> = ({ template }) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const save = useSaveTaskTemplate();
  const options = useOptionsOf(useTemplateAssignees().data);
  const { data: rooms = [] } = useRooms();

  const [title, setTitle] = useState(template?.title ?? '');
  const [frequency, setFrequency] = useState<TaskFrequency>(template?.frequency ?? 'daily');
  const [weekdays, setWeekdays] = useState(template?.weekdays ?? []);
  const [monthDay, setMonthDay] = useState(String(template?.monthDay ?? 1));
  const [dueTime, setDueTime] = useState(template?.dueTime ?? '');
  const [assignment, setAssignment] = useState(template ? assignmentValue(template) : '');
  const [roomId, setRoomId] = useState(template?.room?.id ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [checklist, setChecklist] = useState((template?.checklist ?? []).join('\n'));
  const [urgent, setUrgent] = useState(template?.priority === 'urgent');

  const items = checklist.split('\n').map(line => line.replace(/^\s*[-•*]\s+/, '').trim()).filter(Boolean);
  const tooLong = items.find(item => item.length > MAX_TITLE);
  const itemsError = items.length > MAX_ITEMS ? t('taskTemplates.tooManyItems', { max: MAX_ITEMS })
    : tooLong ? t('tasks.form.tooLong', { max: MAX_TITLE, title: `${tooLong.slice(0, 40)}…` }) : '';
  const day = Number(monthDay);
  const scheduleOk = frequency === 'daily' || (frequency === 'weekly' ? weekdays.length > 0 : Number.isInteger(day) && day >= 1 && day <= 31);
  const canSubmit = !!title.trim() && scheduleOk && !itemsError && !save.isPending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    save.mutate({
      id: template?.id,
      payload: {
        title: title.trim(), description: description.trim(), priority: urgent ? 'urgent' : 'normal', frequency,
        weekdays: frequency === 'weekly' ? weekdays : [], monthDay: frequency === 'monthly' ? day : null,
        dueTime: dueTime || null, checklist: items, roomId: roomId || null, assignment: parseAssignment(assignment),
      },
    }, { onSuccess: () => navigate(LIST_PATH, { replace: true }) });
  };

  return (
    <form onSubmit={submit} className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-8 space-y-5">
      <div>
        <label htmlFor="template-title" className={LABEL}>{t('tasks.form.title')}</label>
        <input id="template-title" required maxLength={MAX_TITLE} value={title} onChange={e => setTitle(e.target.value)} className={INPUT} />
      </div>

      <div role="group" aria-label={t('taskTemplates.frequency')} className="space-y-2">
        <p className={LABEL}>{t('taskTemplates.frequency')}</p>
        <div className="grid grid-cols-3 gap-2">
          {FREQUENCIES.map(key => (
            <button key={key} type="button" aria-pressed={frequency === key} onClick={() => setFrequency(key)} className={chip(frequency === key)}>{t(`taskTemplates.${key}`)}</button>
          ))}
        </div>
      </div>

      {frequency === 'weekly' && (
        <div role="group" aria-label={t('taskTemplates.weekdays')} className="grid grid-cols-4 sm:grid-cols-7 gap-2">
          {WEEKDAYS.map(value => (
            <button key={value} type="button" aria-pressed={weekdays.includes(value)} aria-label={weekdayLong(value, i18n.language)} className={chip(weekdays.includes(value))}
              onClick={() => setWeekdays(days => days.includes(value) ? days.filter(d => d !== value) : [...days, value].sort())}>
              {weekdayShort(value, i18n.language)}
            </button>
          ))}
        </div>
      )}
      {frequency === 'monthly' && (
        <div>
          <label htmlFor="template-month-day" className={LABEL}>{t('taskTemplates.monthDay')}</label>
          <input id="template-month-day" type="number" min={1} max={31} required value={monthDay} onChange={e => setMonthDay(e.target.value)} className={INPUT} />
          {day > 28 && <p className="mt-1.5 text-xs text-on-surface-variant/70">{t('taskTemplates.monthlyHint')}</p>}
        </div>
      )}

      <div>
        <label htmlFor="template-time" className={LABEL}>{t('taskTemplates.time')}</label>
        <input id="template-time" type="time" value={dueTime} onChange={e => setDueTime(e.target.value)} className={INPUT} />
      </div>
      <div>
        <label htmlFor="template-assignee" className={LABEL}>{t('tasks.form.assignee')}</label>
        <SearchSelect id="template-assignee" options={options} value={assignment} onChange={setAssignment}
          placeholder={t('tasks.form.assigneePlaceholder')} emptyText={t('tasks.form.assigneeEmpty')} clearLabel={t('tasks.form.clearAssignee')} />
      </div>
      <div>
        <label htmlFor="template-checklist" className={LABEL}>{t('taskTemplates.checklist')}</label>
        <AutoTextarea id="template-checklist" rows={3} value={checklist} onChange={e => setChecklist(e.target.value)} aria-describedby={CHECKLIST_HINT_ID} aria-invalid={!!itemsError} className={INPUT} />
        <p id={CHECKLIST_HINT_ID} className={cn('mt-1.5 text-xs', itemsError ? 'text-red-600' : 'text-on-surface-variant/70')}>{itemsError || t('taskTemplates.checklistHint')}</p>
      </div>
      {rooms.length > 0 && (
        <div>
          <label htmlFor="template-room" className={LABEL}>{t('tasks.form.room')}</label>
          <SearchSelect id="template-room" options={rooms.map(r => ({ value: r.id, label: r.number, hint: r.type }))} value={roomId} onChange={setRoomId}
            placeholder={t('tasks.form.roomPlaceholder')} emptyText={t('tasks.form.roomEmpty')} clearLabel={t('tasks.form.clearRoom')} />
        </div>
      )}
      <div>
        <label htmlFor="template-description" className={LABEL}>{t('tasks.form.description')}</label>
        <AutoTextarea id="template-description" rows={2} maxLength={2000} value={description} onChange={e => setDescription(e.target.value)} className={INPUT} />
      </div>
      <label className="flex items-center gap-3 min-h-11 text-sm text-on-surface cursor-pointer">
        <input type="checkbox" checked={urgent} onChange={e => setUrgent(e.target.checked)} className="w-5 h-5 accent-red-600" />
        {t('tasks.form.urgent')}
      </label>

      {template && <p className="text-xs text-on-surface-variant/70">{t('taskTemplates.editHint')}</p>}
      <ErrorNote message={save.isError ? taskErrorMessage(save.error, t) : ''} />
      <button type="submit" disabled={!canSubmit}
        className="w-full min-h-12 bg-zinc-900 text-white rounded-xl font-bold text-[11px] tracking-[0.2em] uppercase hover:bg-black transition-colors disabled:opacity-50">
        {save.isPending ? t('common.saving') : t('common.save')}
      </button>
    </form>
  );
};

export const NewTaskTemplate: React.FC = () => {
  const { t } = useTranslation();
  return <FormPage title={t('taskTemplates.new')} backTo={LIST_PATH}><Fields /></FormPage>;
};

export const EditTaskTemplate: React.FC = () => {
  const { t } = useTranslation();
  const { id = '' } = useParams<{ id: string }>();
  const { data: template, isLoading } = useTaskTemplate(id);
  if (isLoading) return <PageLoader />;
  if (!template) return <PageError />;
  return <FormPage title={t('taskTemplates.edit')} backTo={LIST_PATH}><Fields key={id} template={template} /></FormPage>;
};
