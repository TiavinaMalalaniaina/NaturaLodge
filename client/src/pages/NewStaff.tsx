import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { getApiErrorMessage } from '../lib/apiError';
import { generateTempPassword } from '../lib/tempPassword';
import { useCreateStaff, useStaffRoles } from '../hooks/useStaff';
import { SearchSelect } from '../components/SearchSelect';
import { ErrorNote } from '../components/tasks/TaskBits';
import { Identity, IdentityFields } from '../components/staff/IdentityFields';
import { CARD, CredentialsCard, LABEL, SECONDARY, SUBMIT } from '../components/staff/StaffBits';
import { StaffPage } from '../components/staff/StaffPage';

const STAFF_PATH = '/staff';
const EMPTY: Identity = { name: '', username: '', email: '' };

export const NewStaff: React.FC = () => {
  const { t } = useTranslation();
  const create = useCreateStaff();
  const { data: roles = [] } = useStaffRoles();
  const [identity, setIdentity] = useState(EMPTY);
  const [roleId, setRoleId] = useState('');
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ id: string; username: string; password: string } | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleId || create.isPending) return;
    setError('');
    const password = generateTempPassword();
    const email = identity.email.trim();
    create.mutate({ name: identity.name.trim(), username: identity.username.trim(), ...(email && { email }), password, roleId }, {
      onSuccess: member => setCreated({ id: member.id, username: member.username, password }),
      onError:   err => setError(getApiErrorMessage(err, t('common.actionFailed'))),
    });
  };

  if (created) {
    return (
      <StaffPage title={t('staff.form.createdTitle')} backTo={STAFF_PATH}>
        <CredentialsCard username={created.username} password={created.password} />
        <div className="flex flex-wrap gap-2">
          <Link to={`/staff/${created.id}`} className={`${SECONDARY} inline-flex items-center`}>{t('staff.form.openMember')}</Link>
          <button type="button" className={SECONDARY} onClick={() => { setCreated(null); setIdentity(EMPTY); setRoleId(''); }}>{t('staff.form.another')}</button>
        </div>
      </StaffPage>
    );
  }

  return (
    <StaffPage title={t('staff.form.createTitle')} backTo={STAFF_PATH}>
      <form onSubmit={submit} className={CARD}>
        <IdentityFields value={identity} onChange={setIdentity} />
        <div>
          <label htmlFor="staff-role" className={LABEL}>{t('staff.form.role')}</label>
          <SearchSelect id="staff-role" options={roles.filter(r => r.assignable).map(r => ({ value: r.id, label: r.name }))} value={roleId} onChange={setRoleId}
            placeholder={t('staff.form.rolePlaceholder')} emptyText={t('staff.form.roleEmpty')} />
        </div>
        <p className="text-xs text-on-surface-variant/70">{t('staff.form.passwordHint')}</p>
        <ErrorNote message={error} />
        <button type="submit" disabled={create.isPending || !roleId} className={SUBMIT}>{create.isPending ? t('common.saving') : t('staff.form.create')}</button>
      </form>
    </StaffPage>
  );
};
