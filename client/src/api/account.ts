import { AuthUser } from '../context/AuthContext';
import { api } from './client';

export const updateAccount = async (payload: { name: string; email: string | null }): Promise<AuthUser> =>
  (await api.patch<AuthUser>('/auth/me', payload)).data;

export const changePassword = async (payload: { currentPassword: string; newPassword: string }): Promise<{ token: string }> =>
  (await api.post<{ token: string }>('/auth/me/password', payload)).data;
