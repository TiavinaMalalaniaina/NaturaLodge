import React, { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StaffMember } from '../../types';
import { cn } from '../../lib/utils';
import { STAFF_STATUS_DOT_CLASS } from '../../lib/statusColors';

export const INPUT = 'w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60';
export const LABEL = 'text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 block mb-1.5';
export const CARD = 'bg-white rounded-3xl border border-stone-200 p-4 sm:p-8 space-y-4';
export const SUBMIT = 'w-full sm:w-auto min-h-12 px-8 bg-zinc-900 text-white rounded-xl font-bold text-[11px] tracking-[0.2em] uppercase hover:bg-black transition-colors disabled:opacity-50';
export const SECONDARY = 'min-h-11 px-4 rounded-xl border border-stone-200 text-xs font-bold text-on-surface hover:bg-stone-50 transition-colors disabled:opacity-50';

const STATUS_KEY = { active: 'active', 'on-leave': 'onLeave', inactive: 'inactive' } as const;

export const StaffStatus: React.FC<{ status: StaffMember['status'] }> = ({ status }) => {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-2 text-xs text-on-surface/80 whitespace-nowrap">
      <span className={cn('w-1.5 h-1.5 rounded-full', STAFF_STATUS_DOT_CLASS[status])} /> {t(`staff.status.${STATUS_KEY[status]}`)}
    </span>
  );
};

export const StaffAvatar: React.FC<{ member: Pick<StaffMember, 'name' | 'avatar'> }> = ({ member }) => (
  <div aria-hidden className="w-11 h-11 shrink-0 rounded-2xl overflow-hidden bg-teal-50 border border-stone-200 flex items-center justify-center text-xs font-bold text-primary uppercase">
    {member.avatar
      ? <img src={member.avatar} alt="" className="w-full h-full object-cover" />
      : member.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('')}
  </div>
);

// Seul moment où le mot de passe provisoire est visible : il n'est enregistré que haché.
export const CredentialsCard: React.FC<{ username: string; password: string }> = ({ username, password }) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${t('auth.username')} : ${username}\n${t('auth.password')} : ${password}`);
      setCopied(true);
    } catch { /* Presse-papiers refusé : le mot de passe reste lisible à l'écran. */ }
  };
  return (
    <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 sm:p-5 space-y-3">
      <p className="flex items-center gap-2 text-sm font-semibold text-amber-900"><KeyRound className="w-4 h-4 shrink-0" /> {t('staff.credentials.title')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-on-surface-variant/70">{t('auth.username')}</dt><dd className="font-mono break-all select-all">{username}</dd>
        <dt className="text-on-surface-variant/70">{t('auth.password')}</dt><dd className="font-mono font-bold break-all select-all">{password}</dd>
      </dl>
      <p className="text-xs text-amber-900/80">{t('staff.credentials.hint')}</p>
      <button type="button" onClick={copy} className={cn(SECONDARY, 'bg-white inline-flex items-center gap-2')}>
        {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? t('staff.credentials.copied') : t('staff.credentials.copy')}
      </button>
    </div>
  );
};
