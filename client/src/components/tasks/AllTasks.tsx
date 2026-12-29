import React, { useState } from 'react';
import { ListTodo, Search, X } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { useAuth } from '../../context/AuthContext';
import { useDebounce } from '../../hooks/useDebounce';
import { Task, TaskAssignment, TasksParams } from '../../api/tasks';
import { useAssignTasks, useCompleteTasks, useTasks } from '../../hooks/useTasks';
import { ConfirmModal } from '../ConfirmModal';
import { PageError, PageLoader } from '../QueryLoader';
import { SearchSelect } from '../SearchSelect';
import { TABLE_HEAD_ROW, TABLE_WRAPPER, TD, TH, ViewToggle, useStoredView } from '../ViewToggle';
import { ErrorNote, TaskAssigneeLabel, TaskDue, TaskStatusBadge, UrgentBadge, taskErrorMessage } from './TaskBits';
import { AssignTasksModal } from './AssignTasksModal';
import { parseAssignment, useAssigneeOptions } from './assignment';

type Filter = 'open' | 'overdue' | 'today' | 'unassigned' | 'done' | 'cancelled';
const FILTERS: Record<Filter, TasksParams> = {
  open:       { status: 'open' },
  overdue:    { status: 'open', due: 'overdue' },
  today:      { status: 'open', due: 'today' },
  unassigned: { status: 'open', unassigned: true },
  done:       { status: 'done' },
  cancelled:  { status: 'cancelled' },
};
const FILTER_KEYS = Object.keys(FILTERS) as Filter[];
const PAGER = 'px-4 min-h-11 border border-stone-200 rounded-xl text-[10px] font-bold uppercase tracking-widest disabled:opacity-40 hover:border-primary/30 transition-colors';

export const AllTasks: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can } = useAuth();
  const canManage = can('tasks.manage');

  const [filter, setFilter] = useState<Filter>('open');
  const [assignee, setAssignee] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useStoredView('tasks.view');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const debouncedSearch = useDebounce(search);
  const options = useAssigneeOptions(canManage);
  const completeMany = useCompleteTasks();
  const assignMany = useAssignTasks();
  const assignment = parseAssignment(assignee);

  const { data, isLoading } = useTasks({
    ...FILTERS[filter],
    assigneeId: assignment?.type === 'user' ? assignment.id : undefined,
    roleId:     assignment?.type === 'role' ? assignment.id : undefined,
    search:     debouncedSearch.trim() || undefined,
    page, limit: 20,
  });

  // La sélection ne vaut que pour ce qui est affiché.
  const resetTo = (nextPage: number) => { setPage(nextPage); setSelected(new Set()); setNotice(''); setError(''); };

  if (isLoading) return <PageLoader />;
  if (!data) return <PageError />;

  const { data: tasks, meta, today } = data;
  const selectable = (task: Task) => canManage && task.actions.includes('complete');
  // Une tâche terminée par quelqu'un d'autre entre-temps quitte la liste, donc la sélection.
  const selectedTasks = tasks.filter(task => selected.has(task.id) && selectable(task));
  const selectedIds = selectedTasks.map(task => task.id);

  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const onSelectionDone = {
    onSuccess: ({ skipped }: { skipped: string[] }) => {
      resetTo(1);
      if (skipped.length) setNotice(t('tasks.skipped', { count: skipped.length }));
    },
    onError:   (err: unknown) => setError(taskErrorMessage(err, t)),
    onSettled: () => { setConfirming(false); setAssigning(false); },
  };
  const completeSelection = () => { setError(''); completeMany.mutate(selectedIds, onSelectionDone); };
  const assignSelection = (target: TaskAssignment | null) => {
    setError('');
    assignMany.mutate({ ids: selectedIds, assignment: target }, onSelectionDone);
  };

  const checkbox = (task: Task) => (
    <label className="flex items-center justify-center w-11 h-11 -m-2 shrink-0 cursor-pointer" onClick={e => e.stopPropagation()}>
      <input type="checkbox" checked={selected.has(task.id)} onChange={() => toggle(task.id)}
        aria-label={t('tasks.selectTask', { title: task.title })} className="w-5 h-5 accent-primary" />
    </label>
  );

  return (
    <div className="space-y-6">
      <div className="flex gap-2 flex-wrap">
        {FILTER_KEYS.map(key => (
          <button key={key} type="button" onClick={() => { setFilter(key); resetTo(1); }} aria-pressed={filter === key}
            className={cn('px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest border transition-all',
              filter === key ? 'bg-primary text-white border-primary shadow-sm' : 'bg-white text-on-surface-variant border-stone-200 hover:border-primary/30')}>
            {t(`tasks.filter.${key}`)}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-52 max-w-sm">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-outline" />
          <input type="text" value={search} onChange={e => { setSearch(e.target.value); resetTo(1); }}
            placeholder={t('tasks.filter.search')} aria-label={t('tasks.filter.search')}
            className="w-full pl-11 pr-10 py-3 bg-white border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          {search && (
            <button type="button" onClick={() => { setSearch(''); resetTo(1); }} aria-label={t('common.clear')} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-stone-100">
              <X className="w-4 h-4 text-on-surface-variant/50" />
            </button>
          )}
        </div>
        {canManage && (
          <SearchSelect className="flex-1 min-w-52 max-w-sm" options={options} value={assignee} onChange={v => { setAssignee(v); resetTo(1); }}
            aria-label={t('tasks.filter.assignee')} placeholder={t('tasks.filter.assignee')} emptyText={t('tasks.form.assigneeEmpty')} clearLabel={t('tasks.filter.clearAssignee')} />
        )}
        <ViewToggle value={view} onChange={setView} className="ml-auto" />
      </div>

      <ErrorNote message={error} />
      {notice && <p role="status" className="p-3 bg-amber-50 border border-amber-100 rounded-xl text-xs text-amber-800">{notice}</p>}

      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 p-3 bg-teal-50 border border-teal-200 rounded-2xl">
          <p className="text-sm font-bold text-teal-900 mr-auto">{t('tasks.selected', { count: selectedIds.length })}</p>
          <button type="button" onClick={() => setSelected(new Set())} className="min-h-11 px-3 text-[10px] font-bold uppercase tracking-widest text-teal-900/70">{t('tasks.clearSelection')}</button>
          <button type="button" onClick={() => setAssigning(true)} className="min-h-11 px-4 bg-white border border-teal-300 text-teal-900 rounded-xl text-[10px] font-bold uppercase tracking-widest">{t('tasks.assign')}</button>
          <button type="button" onClick={() => setConfirming(true)} className="min-h-11 px-4 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-widest">{t('tasks.completeSelection')}</button>
        </div>
      )}

      <p className="text-xs text-on-surface-variant/60">{t('tasks.total', { count: meta.total })}</p>

      {tasks.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center">
          <ListTodo className="w-10 h-10 text-on-surface-variant/20 mx-auto mb-4 stroke-1" />
          <p className="text-sm font-medium text-on-surface-variant/60">{t('tasks.emptyAll')}</p>
        </div>
      ) : view === 'table' ? (
        <div className={TABLE_WRAPPER}>
          <table className="w-full text-left min-w-[760px]">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                {canManage && <th className={cn(TH, 'w-12')} />}
                <th className={TH}>{t('tasks.column.title')}</th>
                <th className={TH}>{t('tasks.column.assignee')}</th>
                <th className={TH}>{t('tasks.column.room')}</th>
                <th className={TH}>{t('tasks.column.due')}</th>
                <th className={TH}>{t('tasks.column.status')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {tasks.map(task => (
                <tr key={task.id} onClick={() => navigate(`/tasks/${task.id}`)} className="hover:bg-teal-50/60 transition-colors cursor-pointer">
                  {canManage && <td className={TD} onClick={e => e.stopPropagation()}>{selectable(task) && checkbox(task)}</td>}
                  <td className={cn(TD, 'text-sm font-bold text-on-surface')}>
                    <Link to={`/tasks/${task.id}`} onClick={e => e.stopPropagation()} className="mr-2">{task.title}</Link>
                    {task.priority === 'urgent' && <UrgentBadge />}
                  </td>
                  <td className={cn(TD, 'text-xs')}><TaskAssigneeLabel task={task} /></td>
                  <td className={cn(TD, 'text-xs')}>{task.room?.number ?? '—'}</td>
                  <td className={cn(TD, 'text-xs whitespace-nowrap')}><TaskDue task={task} today={today} /></td>
                  <td className={TD}><TaskStatusBadge status={task.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className="space-y-3">
          {tasks.map(task => (
            <li key={task.id} className={cn('bg-white rounded-2xl border p-4 flex items-center gap-4', task.isOverdue ? 'border-red-200' : 'border-stone-200')}>
              {selectable(task) && checkbox(task)}
              <Link to={`/tasks/${task.id}`} className="flex-1 min-w-0 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-on-surface break-words min-w-0">{task.title}</span>
                  {task.priority === 'urgent' && <UrgentBadge />}
                  <TaskStatusBadge status={task.status} />
                </span>
                <span className="block text-xs text-on-surface-variant/70">
                  <TaskAssigneeLabel task={task} />
                  {task.room && <> · {t('tasks.roomNumber', { number: task.room.number })}</>}
                  {' · '}<TaskDue task={task} today={today} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button type="button" disabled={!meta.hasPrevPage} onClick={() => resetTo(meta.page - 1)} className={PAGER}>{t('common.prev')}</button>
          <span className="text-[10px] font-bold text-on-surface-variant/50">{t('common.page')} {meta.page} {t('common.of')} {meta.totalPages}</span>
          <button type="button" disabled={!meta.hasNextPage} onClick={() => resetTo(meta.page + 1)} className={PAGER}>{t('common.next')}</button>
        </div>
      )}

      <AssignTasksModal isOpen={assigning} onClose={() => setAssigning(false)} count={selectedIds.length} onAssign={assignSelection}
        hasInProgress={selectedTasks.some(task => task.status === 'in_progress')} isPending={assignMany.isPending} />
      <ConfirmModal isOpen={confirming} onClose={() => setConfirming(false)} onConfirm={completeSelection} variant="warning"
        title={t('tasks.completeSelectionTitle')} message={t('tasks.completeSelectionMessage', { count: selectedIds.length })}
        confirmLabel={t('tasks.action.complete')} cancelLabel={t('common.back')} isPending={completeMany.isPending} />
    </div>
  );
};
