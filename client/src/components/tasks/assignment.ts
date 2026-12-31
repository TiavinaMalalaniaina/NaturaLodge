import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Task, TaskAssignees, TaskAssignment } from '../../api/tasks';
import { useTaskAssignees } from '../../hooks/useTasks';
import { SearchSelectOption } from '../SearchSelect';

// Valeur du sélecteur : « user:<id> » ou « role:<id> », vide si non attribuée.
export const assignmentValue = (task: Pick<Task, 'assignee' | 'assignedRole'>) =>
  task.assignee ? `user:${task.assignee.id}` : task.assignedRole ? `role:${task.assignedRole.id}` : '';

export function parseAssignment(value: string): TaskAssignment | null {
  if (!value) return null;
  const separator = value.indexOf(':');
  return { type: value.slice(0, separator) === 'role' ? 'role' : 'user', id: value.slice(separator + 1) };
}

export function useAssigneeOptions(enabled: boolean): SearchSelectOption[] {
  return useOptionsOf(useTaskAssignees(enabled).data);
}

export function useOptionsOf(data: TaskAssignees | undefined): SearchSelectOption[] {
  const { t } = useTranslation();
  return useMemo(() => [
    ...(data?.people ?? []).map(p => ({ value: `user:${p.id}`, label: p.name, group: t('tasks.form.people'), hint: p.roleName })),
    ...(data?.roles ?? []).map(r => ({ value: `role:${r.id}`, label: r.name, group: t('tasks.form.teams') })),
  ], [data, t]);
}
