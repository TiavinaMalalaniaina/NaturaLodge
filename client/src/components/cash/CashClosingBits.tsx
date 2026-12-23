import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { formatCurrency } from '../../lib/format';
import { CashClosing } from '../../api/cashClosings';

const STATUS_CLASS = {
  none:      'bg-stone-100 text-on-surface-variant/60',
  draft:     'bg-amber-100 text-amber-800',
  submitted: 'bg-sky-100 text-sky-800',
  validated: 'bg-emerald-100 text-emerald-800',
  import:    'bg-violet-100 text-violet-800',
} as const;

export const ClosingStatusBadge: React.FC<{ closing: CashClosing | null }> = ({ closing }) => {
  const { t } = useTranslation();
  const key = !closing ? 'none' : closing.source === 'import' ? 'import' : closing.status;
  return (
    <span className={cn('shrink-0 px-2.5 py-1 rounded-full text-[9px] font-bold uppercase tracking-widest whitespace-nowrap', STATUS_CLASS[key])}>
      {t(`cashClosing.status.${key}`)}
    </span>
  );
};

export const DifferenceValue: React.FC<{ value: number | null }> = ({ value }) => {
  const { t } = useTranslation();
  if (value == null) return <span className="text-on-surface-variant/40">—</span>;
  if (value === 0) return <span className="text-emerald-700">{t('cashClosing.balanced')}</span>;
  return (
    <span className={value < 0 ? 'text-red-600' : 'text-sky-700'}>
      {value > 0 ? t('cashClosing.surplusAmount', { amount: formatCurrency(value) }) : t('cashClosing.shortageAmount', { amount: formatCurrency(-value) })}
    </span>
  );
};
