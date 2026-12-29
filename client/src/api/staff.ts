import { api } from './client';
import { StaffMember } from '../types';
import { formatRelativeTime } from '../lib/relativeTime';
import i18n from '../i18n';

interface ApiStaff {
  id: string; username: string; email: string | null; name: string;
  role: { id: string; name: string }; status: string; avatar?: string | null;
  joinedDate: string; lastActiveAt: string | null;
  mustChangePassword: boolean; actions: StaffMember['actions']; openTasks?: number;
}

const STATUS_MAP: Record<string, StaffMember['status']> = {
  ACTIVE: 'active', ON_LEAVE: 'on-leave', INACTIVE: 'inactive',
};

export function normalizeStaff(s: ApiStaff): StaffMember {
  return {
    id: s.id,
    name: s.name,
    username: s.username,
    email: s.email ?? '',
    role: s.role.name,
    roleId: s.role.id,
    status: STATUS_MAP[s.status] ?? 'active',
    avatar: s.avatar ?? undefined,
    joinedDate: new Date(s.joinedDate).toLocaleDateString(i18n.language, { month: 'short', year: 'numeric' }),
    lastSeen: s.lastActiveAt ? formatRelativeTime(new Date(s.lastActiveAt), new Date(), i18n.t) : null,
    mustChangePassword: s.mustChangePassword,
    actions: s.actions,
    openTasks: s.openTasks ?? 0,
  };
}

export const fetchStaff = async (): Promise<StaffMember[]> => {
  const { data } = await api.get<ApiStaff[]>('/staff');
  return data.map(normalizeStaff);
};

export const fetchStaffMember = async (id: string): Promise<StaffMember> =>
  normalizeStaff((await api.get<ApiStaff>(`/staff/${id}`)).data);

export interface StaffRoleOption { id: string; name: string; assignable: boolean }

export const fetchStaffRoles = async (): Promise<StaffRoleOption[]> => (await api.get<StaffRoleOption[]>('/staff/roles')).data;

export interface CreateStaffPayload {
  name:     string;
  username: string;
  email?:   string;
  password: string;
  roleId:   string;
}

export const createStaff = async (payload: CreateStaffPayload): Promise<StaffMember> =>
  normalizeStaff((await api.post<ApiStaff>('/staff', payload)).data);

const STATUS_TO_API: Record<StaffMember['status'], string> = {
  active: 'ACTIVE', 'on-leave': 'ON_LEAVE', inactive: 'INACTIVE',
};

export interface UpdateStaffPayload {
  name?:     string;
  username?: string;
  email?:    string | null;
  roleId?:   string;
  status?:   StaffMember['status'];
}

export const updateStaff = async (id: string, { status, ...payload }: UpdateStaffPayload): Promise<StaffMember> =>
  normalizeStaff((await api.patch<ApiStaff>(`/staff/${id}`, { ...payload, ...(status && { status: STATUS_TO_API[status] }) })).data);

export const resetStaffPassword = async (id: string, password: string): Promise<void> => {
  await api.patch(`/staff/${id}/password`, { password });
};

export const revokeStaffSessions = async (id: string): Promise<void> => {
  await api.post(`/staff/${id}/revoke-sessions`);
};

export const deleteStaff = async (id: string): Promise<void> => {
  await api.delete(`/staff/${id}`);
};
