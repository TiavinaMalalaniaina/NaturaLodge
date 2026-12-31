import { api } from './client';

export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'cancelled';
export type TaskPriority = 'normal' | 'urgent';
// Actions que le serveur accepterait maintenant pour cet utilisateur (task.service.ts: isAllowed).
export type TaskAction = 'start' | 'claim' | 'release' | 'complete' | 'reopen' | 'cancel' | 'edit';
export type TaskEventType =
  | 'created' | 'updated' | 'assigned' | 'started' | 'claimed' | 'released'
  | 'completed' | 'reopened' | 'cancelled' | 'comment';

interface Ref { id: string; name: string }

export interface Task {
  id:           string;
  title:        string;
  description:  string;
  priority:     TaskPriority;
  status:       TaskStatus;
  dueDate:      string | null; // AAAA-MM-JJ, journée de l'hôtel
  dueTime:      string | null; // HH:mm
  isOverdue:    boolean;
  assignee:     (Ref & { isActive: boolean }) | null;
  assignedRole: Ref | null;
  room:         { id: string; number: string } | null;
  createdBy:    Ref | null;
  completedBy:  Ref | null;
  completedAt:  string | null;
  createdAt:    string;
  kind:         'GENERAL' | 'CLEANING';
  templateId:   string | null;
  actions:      TaskAction[];
}

export interface TaskEvent {
  id:        string;
  type:      TaskEventType;
  author:    Ref | null;
  comment:   string;
  details:   { from?: string | null; to?: string | null; fields?: string[]; onBehalf?: boolean; auto?: 'checkout' | 'template' | 'superseded' | 'checkout_reverted' } | null;
  createdAt: string;
}

export interface TaskChecklistItem { id: string; label: string; doneAt: string | null; doneBy: Ref | null }

export interface TaskDetail extends Task { events: TaskEvent[]; checklist: TaskChecklistItem[] }

export interface MyTasks { today: string; open: Task[]; doneToday: Task[] }

export interface TasksPage {
  today: string;
  data:  Task[];
  meta:  { total: number; page: number; limit: number; totalPages: number; hasNextPage: boolean; hasPrevPage: boolean };
}

export interface TasksParams {
  status?:     'open' | TaskStatus;
  due?:        'overdue' | 'today';
  unassigned?: boolean;
  assigneeId?: string;
  roleId?:     string;
  search?:     string;
  page?:       number;
  limit?:      number;
}

export interface TaskAssignment { type: 'user' | 'role'; id: string }

export interface TaskPayload {
  title:       string;
  description: string;
  priority:    TaskPriority;
  dueDate:     string | null;
  dueTime:     string | null;
  roomId:      string | null;
  assignment:  TaskAssignment | null;
}

export interface TaskAssignees {
  people: { id: string; name: string; roleName: string }[];
  roles:  Ref[];
}

// ─── Normalisation ───────────────────────────────────────────────

type Raw<T extends Task> = Omit<T, 'status' | 'priority' | 'events'> & { status: string; priority: string };
type RawDetail = Raw<TaskDetail> & { events: (Omit<TaskEvent, 'type'> & { type: string })[] };

const normalize = (raw: Raw<Task>): Task => ({
  ...raw,
  status:   raw.status.toLowerCase() as TaskStatus,
  priority: raw.priority.toLowerCase() as TaskPriority,
});

const normalizeDetail = (raw: RawDetail): TaskDetail => ({
  ...normalize(raw),
  checklist: raw.checklist,
  events: raw.events.map(e => ({ ...e, type: e.type.toLowerCase() as TaskEventType })),
});

const toBody = (payload: Partial<TaskPayload>) => ({
  ...payload,
  ...(payload.priority ? { priority: payload.priority.toUpperCase() } : {}),
});

// ─── Appels ──────────────────────────────────────────────────────

export const fetchMyTasks = async (): Promise<MyTasks> => {
  const { data } = await api.get<{ today: string; open: Raw<Task>[]; doneToday: Raw<Task>[] }>('/tasks/mine');
  return { today: data.today, open: data.open.map(normalize), doneToday: data.doneToday.map(normalize) };
};

export const fetchTasks = async (params: TasksParams): Promise<TasksPage> => {
  const { data } = await api.get<Omit<TasksPage, 'data'> & { data: Raw<Task>[] }>('/tasks', { params });
  return { ...data, data: data.data.map(normalize) };
};

export const fetchTask = async (id: string): Promise<TaskDetail> =>
  normalizeDetail((await api.get<RawDetail>(`/tasks/${id}`)).data);

export const fetchTaskAssignees = async (): Promise<TaskAssignees> =>
  (await api.get<TaskAssignees>('/tasks/assignees')).data;

export const createTask = async (payload: TaskPayload): Promise<TaskDetail> =>
  normalizeDetail((await api.post<RawDetail>('/tasks', toBody(payload))).data);

export const createTasks = async (payload: Omit<TaskPayload, 'title'> & { titles: string[] }): Promise<{ ids: string[] }> =>
  (await api.post<{ ids: string[] }>('/tasks/batch', toBody(payload))).data;

export const updateTask = async ({ id, payload }: { id: string; payload: Partial<TaskPayload> }): Promise<TaskDetail> =>
  normalizeDetail((await api.patch<RawDetail>(`/tasks/${id}`, toBody(payload))).data);

export interface TaskActionArgs {
  id:     string;
  action: Exclude<TaskAction, 'edit'> | 'comments';
  body?:  { comment?: string; reason?: string };
}

export const runTaskAction = async ({ id, action, body }: TaskActionArgs): Promise<TaskDetail> =>
  normalizeDetail((await api.post<RawDetail>(`/tasks/${id}/${action}`, body ?? {})).data);

export const checkTaskItem = async ({ id, itemId, done }: { id: string; itemId: string; done: boolean }): Promise<TaskDetail> =>
  normalizeDetail((await api.put<RawDetail>(`/tasks/${id}/checklist/${itemId}`, { done })).data);

export const assignTasks = async (payload: { ids: string[]; assignment: TaskAssignment | null }): Promise<{ assigned: string[]; skipped: string[] }> =>
  (await api.post<{ assigned: string[]; skipped: string[] }>('/tasks/assign', payload)).data;

export const completeTasks = async (ids: string[]): Promise<{ completed: string[]; skipped: string[] }> =>
  (await api.post<{ completed: string[]; skipped: string[] }>('/tasks/complete', { ids })).data;
