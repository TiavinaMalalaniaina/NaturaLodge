import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { changePassword, updateAccount } from '../api/account';
import { getApiErrorMessage } from '../lib/apiError';
import { useAuth } from '../context/AuthContext';
import { ErrorNote } from '../components/tasks/TaskBits';
import { IdentityFields } from '../components/staff/IdentityFields';
import { CARD, INPUT, LABEL, SUBMIT } from '../components/staff/StaffBits';
import { StaffPage } from '../components/staff/StaffPage';

const MIN_PASSWORD = 8;
const NO_PASSWORDS = { currentPassword: '', newPassword: '', confirm: '' };
const PASSWORD_FIELDS = [
  { key: 'currentPassword', label: 'account.currentPassword', autoComplete: 'current-password' },
  { key: 'newPassword', label: 'resetPassword.newPassword', autoComplete: 'new-password' },
  { key: 'confirm', label: 'resetPassword.confirmPassword', autoComplete: 'new-password' },
] as const;

export const Account: React.FC = () => {
  const { t } = useTranslation();
  const { user, setUser, replaceToken } = useAuth();
  const [identity, setIdentity] = useState({ name: user?.name ?? '', username: user?.username ?? '', email: user?.email ?? '' });
  const [passwords, setPasswords] = useState(NO_PASSWORDS);
  const save = useMutation({ mutationFn: updateAccount, onSuccess: updated => { setUser(updated); setIdentity({ name: updated.name, username: updated.username, email: updated.email ?? '' }); } });
  const change = useMutation({ mutationFn: changePassword, onSuccess: ({ token }) => { replaceToken(token); setPasswords(NO_PASSWORDS); } });

  const dirty = identity.name !== user?.name || identity.email !== (user?.email ?? '');
  const mismatch = passwords.confirm !== '' && passwords.confirm !== passwords.newPassword;
  const canChange = !!passwords.currentPassword && passwords.newPassword.length >= MIN_PASSWORD && passwords.confirm === passwords.newPassword;

  return (
    <StaffPage title={t('account.title')}>
      <p className="text-sm text-on-surface-variant/70">{t('account.role', { role: user?.role })}</p>

      <form className={CARD} onSubmit={e => { e.preventDefault(); save.mutate({ name: identity.name.trim(), email: identity.email.trim() || null }); }}>
        <h3 className="text-sm font-bold text-on-surface">{t('staff.section.identity')}</h3>
        <IdentityFields value={identity} onChange={setIdentity} usernameDisabled />
        <ErrorNote message={save.isError ? getApiErrorMessage(save.error, t('common.actionFailed')) : ''} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!dirty || save.isPending} className={SUBMIT}>{save.isPending ? t('common.saving') : t('common.save')}</button>
          {save.isSuccess && !dirty && <span role="status" className="text-xs text-emerald-700">{t('staff.saved')}</span>}
        </div>
      </form>

      <form className={CARD} onSubmit={e => { e.preventDefault(); if (canChange) change.mutate({ currentPassword: passwords.currentPassword, newPassword: passwords.newPassword }); }}>
        <h3 className="text-sm font-bold text-on-surface">{t('account.changePassword')}</h3>
        <input type="text" name="username" autoComplete="username" value={user?.username ?? ''} readOnly hidden />
        {PASSWORD_FIELDS.map(({ key, label, autoComplete }) => (
          <div key={key}>
            <label htmlFor={key} className={LABEL}>{t(label)}</label>
            <input id={key} type="password" required autoComplete={autoComplete} value={passwords[key]} onChange={e => { change.reset(); setPasswords(p => ({ ...p, [key]: e.target.value })); }} className={INPUT} />
          </div>
        ))}
        <p className="text-xs text-on-surface-variant/70">{t('account.passwordHint')}</p>
        <ErrorNote message={mismatch ? t('resetPassword.passwordMismatch') : change.isError ? getApiErrorMessage(change.error, t('common.actionFailed')) : ''} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={!canChange || change.isPending} className={SUBMIT}>{change.isPending ? t('common.saving') : t('account.changePassword')}</button>
          {change.isSuccess && <span role="status" className="text-xs text-emerald-700">{t('account.passwordChanged')}</span>}
        </div>
      </form>
    </StaffPage>
  );
};
