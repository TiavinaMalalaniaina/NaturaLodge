import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  createStaff, deleteStaff, fetchStaff, fetchStaffMember, fetchStaffRoles, resetStaffPassword, revokeStaffSessions, updateStaff, UpdateStaffPayload,
} from '../api/staff';

export const STAFF_KEY = ['staff'] as const;

export function useStaff() {
  return useQuery({ queryKey: STAFF_KEY, queryFn: fetchStaff });
}

export function useStaffMember(id: string) {
  return useQuery({ queryKey: [...STAFF_KEY, 'detail', id], queryFn: () => fetchStaffMember(id) });
}

export function useStaffRoles() {
  return useQuery({ queryKey: [...STAFF_KEY, 'roles'], queryFn: fetchStaffRoles });
}

function useStaffMutation<V, R>(mutationFn: (variables: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn, onSuccess: () => { void qc.invalidateQueries({ queryKey: STAFF_KEY }); } });
}

export const useCreateStaff = () => useStaffMutation(createStaff);

export const useUpdateStaff = () =>
  useStaffMutation(({ id, ...payload }: { id: string } & UpdateStaffPayload) => updateStaff(id, payload));

export const useResetStaffPassword = () =>
  useStaffMutation(({ id, password }: { id: string; password: string }) => resetStaffPassword(id, password));

export const useRevokeStaffSessions = () => useStaffMutation(revokeStaffSessions);

// La fiche supprimée ne doit pas être rechargée (404) avant le retour à la liste.
export function useDeleteStaff() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: deleteStaff, onSuccess: () => qc.invalidateQueries({ queryKey: STAFF_KEY, exact: true }) });
}
