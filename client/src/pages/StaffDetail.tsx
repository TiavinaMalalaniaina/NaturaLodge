import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import { useTranslation } from 'react-i18next';
import { StaffMember } from '../types';
import { cn } from '../lib/utils';
import { getApiErrorMessage } from '../lib/apiError';
import { generateTempPassword } from '../lib/tempPassword';
import { useAuth } from '../context/AuthContext';
import { useDeleteStaff, useResetStaffPassword, useRevokeStaffSessions, useStaffMember, useStaffRoles, useUpdateStaff } from '../hooks/useStaff';
import { ConfirmModal } from '../components/ConfirmModal';
import { PageError, PageLoader } from '../components/QueryLoader';
import { SearchSelect } from '../components/SearchSelect';
import { ErrorNote } from '../components/tasks/TaskBits';
import { IdentityFields } from '../components/staff/IdentityFields';
import { CARD, CredentialsCard, LABEL, SECONDARY, StaffStatus, SUBMIT } from '../components/staff/StaffBits';
import { StaffPage } from '../components/staff/StaffPage';

const STAFF_PATH = '/staff';
const HEADING = 'text-sm font-bold text-on-surface';

type Confirm = { kind: 'role'; roleId: string; roleName: string } | { kind: 'deactivate' | 'reset' | 'revoke' | 'delete' };

const IdentitySection: React.FC<{ member: StaffMember }> = ({ member }) => {
  const { t } = useTranslation();
  const update = useUpdateStaff();
  const [identity, setIdentity] = useState({ name: member.name, username: member.username, email: member.email });
  const [error, setError] = useState('');
  const canEdit = member.actions.includes('edit');
  const dirty = identity.name !== member.name || identity.username !== member.username || identity.email !== member.email;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    update.mutate({ id: member.id, name: identity.name.trim(), username: identity.username.trim(), email: identity.email.trim() || null }, {
      onSuccess: saved => setIdentity({ name: saved.name, username: saved.username, email: saved.email }),
      onError:   err => setError(getApiErrorMessage(err, t('common.actionFailed'))),
    });
  };

  return (
    <form onSubmit={submit} className={CARD}>
      <h3 className={HEADING}>{t('staff.section.identity')}</h3>
      <IdentityFields value={identity} onChange={setIdentity} disabled={!canEdit} />
      <ErrorNote message={error} />
      {canEdit && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!dirty || update.isPending} className={SUBMIT}>{update.isPending ? t('common.saving') : t('common.save')}</button>
          {update.isSuccess && !dirty && <span role="status" className="text-xs text-emerald-700">{t('staff.saved')}</span>}
        </div>
      )}
    </form>
  );
};

const MemberView: React.FC<{ member: StaffMember }> = ({ member }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: roles = [] } = useStaffRoles();
  const update = useUpdateStaff();
  const reset = useResetStaffPassword();
  const revoke = useRevokeStaffSessions();
  const remove = useDeleteStaff();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [password, setPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const has = (action: StaffMember['actions'][number]) => member.actions.includes(action);
  const canAssign = has('assign');
  const canReset = has('reset_password');
  const canRevoke = has('revoke_sessions');
  const canDelete = has('delete');
  const isSelf = member.id === user?.id;
  const isPending = update.isPending || reset.isPending || revoke.isPending || remove.isPending;

  const callbacks = (onDone?: () => void) => ({
    onSuccess: () => { setConfirm(null); onDone?.(); },
    onError:   (err: unknown) => { setConfirm(null); setError(getApiErrorMessage(err, t('common.actionFailed'))); },
  });
  const start = () => { setError(''); setNotice(''); };
  const setStatus = (status: StaffMember['status']) => { start(); update.mutate({ id: member.id, status }, callbacks()); };

  const askRole = (roleId: string) => {
    const role = roles.find(r => r.id === roleId);
    if (role && roleId !== member.roleId) setConfirm({ kind: 'role', roleId, roleName: role.name });
  };

  const run = () => {
    if (!confirm) return;
    start();
    if (confirm.kind === 'role') update.mutate({ id: member.id, roleId: confirm.roleId }, callbacks());
    if (confirm.kind === 'deactivate') update.mutate({ id: member.id, status: 'inactive' }, callbacks(() => setPassword('')));
    if (confirm.kind === 'revoke') revoke.mutate(member.id, callbacks(() => setNotice(t('staff.revoked'))));
    if (confirm.kind === 'delete') remove.mutate(member.id, callbacks(() => navigate(STAFF_PATH, { replace: true })));
    if (confirm.kind === 'reset') {
      const next = generateTempPassword();
      reset.mutate({ id: member.id, password: next }, callbacks(() => setPassword(next)));
    }
  };

  const confirmMessage = () => {
    if (!confirm) return '';
    const base = t(`staff.confirm.${confirm.kind}.message`, { name: member.name, role: confirm.kind === 'role' ? confirm.roleName : '' });
    return confirm.kind === 'deactivate' && member.openTasks > 0 ? `${base} ${t('staff.openTasks', { count: member.openTasks })}` : base;
  };

  return (
    <StaffPage title={member.name} backTo={STAFF_PATH}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-on-surface-variant/70">
        <span className="font-bold text-on-surface">{member.role}</span>
        <StaffStatus status={member.status} />
        <span>{member.lastSeen ? t('staff.lastSeen', { when: member.lastSeen }) : t('staff.neverLoggedIn')}</span>
        <span>{t('staff.joinedDate', { date: member.joinedDate })}</span>
      </div>
      {member.mustChangePassword && !password && <p className="text-xs text-amber-800">{t('staff.mustChangePassword')}</p>}
      {isSelf && <p className="text-xs text-on-surface-variant/70">{t('staff.selfHint')}</p>}
      {!isSelf && member.actions.length === 0 && <p className="text-xs text-on-surface-variant/70">{t('staff.readOnly')}</p>}

      <ErrorNote message={error} />
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {password && <CredentialsCard username={member.username} password={password} />}

      <IdentitySection member={member} />

      {canAssign && (
        <section className={CARD}>
          <h3 className={HEADING}>{t('staff.section.access')}</h3>
          <div>
            <label htmlFor="member-role" className={LABEL}>{t('staff.form.role')}</label>
            <SearchSelect id="member-role" options={roles.filter(r => r.assignable || r.id === member.roleId).map(r => ({ value: r.id, label: r.name }))} value={member.roleId} disabled={isPending}
              onChange={askRole}
              emptyText={t('staff.form.roleEmpty')} />
          </div>
          <div>
            <p className={LABEL}>{t('staff.condition')}</p>
            <div className="flex flex-wrap gap-2">
              {member.status !== 'active' && <button type="button" disabled={isPending} onClick={() => setStatus('active')} className={SECONDARY}>{member.status === 'inactive' ? t('staff.action.reactivate') : t('staff.action.backFromLeave')}</button>}
              {member.status === 'active' && <button type="button" disabled={isPending} onClick={() => setStatus('on-leave')} className={SECONDARY}>{t('staff.action.onLeave')}</button>}
              {member.status !== 'inactive' && <button type="button" disabled={isPending} onClick={() => setConfirm({ kind: 'deactivate' })} className={cn(SECONDARY, 'text-red-700 border-red-200 hover:bg-red-50')}>{t('staff.action.deactivate')}</button>}
            </div>
            <p className="mt-2 text-xs text-on-surface-variant/70">{t('staff.statusHint')}</p>
          </div>
        </section>
      )}

      {(canReset || canDelete) && (
        <section className={CARD}>
          <h3 className={HEADING}>{t('staff.section.security')}</h3>
          <div className="flex flex-wrap gap-2">
            {canReset && <button type="button" disabled={isPending} onClick={() => setConfirm({ kind: 'reset' })} className={SECONDARY}>{t('staff.resetPassword')}</button>}
            {canRevoke && member.status !== 'inactive' && <button type="button" disabled={isPending} onClick={() => setConfirm({ kind: 'revoke' })} className={SECONDARY}>{t('staff.action.revoke')}</button>}
            {canDelete && <button type="button" disabled={isPending} onClick={() => setConfirm({ kind: 'delete' })} className={cn(SECONDARY, 'text-red-700 border-red-200 hover:bg-red-50')}>{t('staff.action.delete')}</button>}
          </div>
        </section>
      )}

      <ConfirmModal
        isOpen={!!confirm} onClose={() => setConfirm(null)} onConfirm={run} isPending={isPending}
        title={confirm ? t(`staff.confirm.${confirm.kind}.title`) : ''} message={confirmMessage()}
        confirmLabel={t('common.confirm')} cancelLabel={t('common.cancel')}
        variant={confirm?.kind === 'delete' || confirm?.kind === 'deactivate' ? 'danger' : 'warning'}
      />
    </StaffPage>
  );
};

export const StaffDetail: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { data: member, isLoading, error } = useStaffMember(id);
  if (isLoading) return <PageLoader />;
  if (!member) {
    return isAxiosError(error) && error.response?.status === 404
      ? <StaffPage title={t('staff.notFound')} backTo={STAFF_PATH}>{null}</StaffPage>
      : <PageError />;
  }
  return <MemberView key={id} member={member} />;
};
