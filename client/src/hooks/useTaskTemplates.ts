import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  deleteTaskTemplate, fetchTaskTemplate, fetchTaskTemplates, fetchTemplateAssignees, saveTaskTemplate, setTaskTemplateActive,
} from '../api/taskTemplates';
import { TASKS_KEY } from './useTasks';

// Sous TASKS_KEY : enregistrer un modèle peut créer la tâche du jour.
const TEMPLATES_KEY = [...TASKS_KEY, 'templates'] as const;

export const useTaskTemplates = () => useQuery({ queryKey: TEMPLATES_KEY, queryFn: fetchTaskTemplates });
export const useTaskTemplate = (id: string) =>
  useQuery({ queryKey: [...TEMPLATES_KEY, id], queryFn: () => fetchTaskTemplate(id), enabled: !!id, retry: false });
export const useTemplateAssignees = () => useQuery({ queryKey: [...TEMPLATES_KEY, 'assignees'], queryFn: fetchTemplateAssignees });

function useTemplateMutation<TArgs>(mutationFn: (args: TArgs) => Promise<void>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSettled: () => { void qc.invalidateQueries({ queryKey: TASKS_KEY }); } });
}

export const useSaveTaskTemplate      = () => useTemplateMutation(saveTaskTemplate);
export const useSetTaskTemplateActive = () => useTemplateMutation(setTaskTemplateActive);
export const useDeleteTaskTemplate    = () => useTemplateMutation(deleteTaskTemplate);
