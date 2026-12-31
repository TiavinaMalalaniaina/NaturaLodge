import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  TaskDetail, TasksParams, assignTasks, checkTaskItem, completeTasks, createTask, createTasks, fetchMyTasks, fetchTask, fetchTaskAssignees,
  fetchTasks, runTaskAction, updateTask,
} from '../api/tasks';

export const TASKS_KEY = ['tasks'] as const;

// Pas encore de notifications (lot 2) : les listes se rechargent seules, y compris au retour sur l'application.
const LIVE = { refetchInterval: 60_000, refetchOnWindowFocus: true } as const;

// Une tâche de ménage change l'état de sa chambre.
function reload(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: TASKS_KEY });
  void qc.invalidateQueries({ queryKey: ['rooms'] });
}

export function useMyTasks() {
  return useQuery({ queryKey: [...TASKS_KEY, 'mine'], queryFn: fetchMyTasks, ...LIVE });
}

export function useTasks(params: TasksParams) {
  return useQuery({
    queryKey: [...TASKS_KEY, 'list', params],
    queryFn:  () => fetchTasks(params),
    placeholderData: (prev) => prev,
    ...LIVE,
  });
}

export function useTask(id: string) {
  return useQuery({ queryKey: [...TASKS_KEY, 'detail', id], queryFn: () => fetchTask(id), enabled: !!id, retry: false });
}

export function useTaskAssignees(enabled: boolean) {
  return useQuery({ queryKey: [...TASKS_KEY, 'assignees'], queryFn: fetchTaskAssignees, enabled });
}

// Rechargement même en cas d'échec : un 409 veut dire que l'écran n'est plus à jour.
function useTaskMutation<TArgs>(mutationFn: (args: TArgs) => Promise<TaskDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (task) => { qc.setQueryData([...TASKS_KEY, 'detail', task.id], task); },
    onSettled: () => { reload(qc); },
  });
}

export const useCreateTask = () => useTaskMutation(createTask);
export const useUpdateTask = () => useTaskMutation(updateTask);
export const useTaskAction = () => useTaskMutation(runTaskAction);
export const useCheckTaskItem = () => useTaskMutation(checkTaskItem);

// Actions sur plusieurs tâches : pas de fiche à mettre en cache, seulement les listes à recharger.
function useTasksMutation<TArgs, TResult>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => { reload(qc); } });
}

export const useCreateTasks   = () => useTasksMutation(createTasks);
export const useAssignTasks   = () => useTasksMutation(assignTasks);
export const useCompleteTasks = () => useTasksMutation(completeTasks);
