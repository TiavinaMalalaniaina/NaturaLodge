import React from 'react';
import { useTranslation } from 'react-i18next';
import { INPUT, LABEL } from './StaffBits';

export interface Identity { name: string; username: string; email: string }

const USERNAME_PATTERN = '[A-Za-z0-9._\\-]+';
const NO_CAPITALS = 'none';

interface Props { value: Identity; onChange: (value: Identity) => void; disabled?: boolean; usernameDisabled?: boolean }

export const IdentityFields: React.FC<Props> = ({ value, onChange, disabled, usernameDisabled }) => {
  const { t } = useTranslation();
  return (
    <>
      <div>
        <label htmlFor="staff-name" className={LABEL}>{t('staff.form.name')}</label>
        <input id="staff-name" required maxLength={100} disabled={disabled} value={value.name} onChange={e => onChange({ ...value, name: e.target.value })} className={INPUT} />
      </div>
      <div>
        <label htmlFor="staff-username" className={LABEL}>{t('auth.username')}</label>
        <input id="staff-username" required minLength={3} maxLength={50} pattern={USERNAME_PATTERN} title={t('staff.form.usernameHint')} autoCapitalize={NO_CAPITALS} spellCheck={false}
          autoComplete="off" disabled={disabled || usernameDisabled} value={value.username} onChange={e => onChange({ ...value, username: e.target.value })} className={INPUT} />
        {!disabled && !usernameDisabled && <p className="mt-1.5 text-xs text-on-surface-variant/70">{t('staff.form.usernameHint')}</p>}
      </div>
      <div>
        <label htmlFor="staff-email" className={LABEL}>{t('staff.form.email')}</label>
        <input id="staff-email" type="email" autoComplete="off" disabled={disabled} value={value.email} onChange={e => onChange({ ...value, email: e.target.value })} className={INPUT} />
      </div>
    </>
  );
};
