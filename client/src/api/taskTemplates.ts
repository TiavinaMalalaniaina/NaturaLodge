import { api } from './client';
import { Task, TaskAssignees, TaskAssignment, TaskPriority } from './tasks';

export type TaskFrequency = 'daily' | 'weekly' | 'monthly';

export interface TaskTemplate {
  id:           string;
  title:        string;
  description:  string;
  priority:     TaskPriority;
  frequency:    TaskFrequency;
  weekdays:     number[]; // 1 = lundi … 7 = dimanche
  monthDay:     number | null;
  dueTime:      string | null;
  checklist:    string[];
  assignee:     Task['assignee'];
  assignedRole: Task['assignedRole'];
  room:         Task['room'];
  isActive:     boolean;
}

export interface TaskTemplatePayload {
  title:       string;
  description: string;
  priority:    TaskPriority;
  frequency:   TaskFrequency;
  weekdays:    number[];
  monthDay:    number | null;
  dueTime:     string | null;
  checklist:   string[];
  roomId:      string | null;
  assignment:  TaskAssignment | null;
}

type Raw = Omit<TaskTemplate, 'priority' | 'frequency'> & { priority: string; frequency: string };

const normalize = (raw: Raw): TaskTemplate => ({
  ...raw, priority: raw.priority.toLowerCase() as TaskPriority, frequency: raw.frequency.toLowerCase() as TaskFrequency,
});
const toBody = (payload: TaskTemplatePayload) => ({
  ...payload, priority: payload.priority.toUpperCase(), frequency: payload.frequency.toUpperCase(),
});

const PATH = '/task-templates';

export const fetchTaskTemplates = async (): Promise<TaskTemplate[]> => (await api.get<Raw[]>(PATH)).data.map(normalize);
export const fetchTaskTemplate = async (id: string): Promise<TaskTemplate> => normalize((await api.get<Raw>(`${PATH}/${id}`)).data);
export const fetchTemplateAssignees = async (): Promise<TaskAssignees> => (await api.get<TaskAssignees>(`${PATH}/assignees`)).data;

export const saveTaskTemplate = async ({ id, payload }: { id?: string; payload: TaskTemplatePayload }): Promise<void> => {
  await (id ? api.patch(`${PATH}/${id}`, toBody(payload)) : api.post(PATH, toBody(payload)));
};
export const setTaskTemplateActive = async ({ id, isActive }: { id: string; isActive: boolean }): Promise<void> => {
  await api.post(`${PATH}/${id}/${isActive ? 'resume' : 'pause'}`);
};
export const deleteTaskTemplate = async (id: string): Promise<void> => { await api.delete(`${PATH}/${id}`); };
