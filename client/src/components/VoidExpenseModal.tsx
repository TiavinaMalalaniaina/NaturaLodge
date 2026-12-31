import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Expense } from '../api/expenses';
import { useVoidExpense } from '../hooks/useExpenses';
import { getApiErrorMessage } from '../lib/apiError';
import { formatCurrency, formatDate } from '../lib/format';
import { AutoTextarea } from './AutoTextarea';
import { Modal } from './Modal';

const MIN_REASON = 3;

export const VoidExpenseModal: React.FC<{ expense: Expense; onClose: () => void }> = ({ expense, onClose }) => {
  const { t } = useTranslation();
  const voidExpense = useVoidExpense();
  const [reason, setReason] = useState('');
  const isValid = reason.trim().length >= MIN_REASON;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || voidExpense.isPending) return;
    voidExpense.mutate({ id: expense.id, reason: reason.trim() }, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} title={t('expenses.void')}
      className="max-w-lg bg-white rounded-3xl shadow-2xl border border-stone-100 overflow-hidden">
      <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-5">
        <h3 className="font-display italic text-2xl text-primary leading-none">{t('expenses.void')}</h3>

        <div className="p-4 bg-stone-50 border border-stone-200 rounded-xl">
          <p className="text-sm font-bold text-on-surface break-words">{expense.description}</p>
          <p className="text-xs text-on-surface-variant mt-1">
            {formatCurrency(expense.amount)} · {expense.paidFrom.name} · {formatDate(expense.incurredAt)}
          </p>
        </div>

        <div className="space-y-2 text-sm text-on-surface-variant">
          <p>{t('expenses.voidEffect', { account: expense.paidFrom.name, interpolation: { escapeValue: false } })}</p>
          <p>{t('expenses.voidClosing')}</p>
          <p>{t('expenses.voidStock')}</p>
        </div>

        <div>
          <label htmlFor="void-reason" className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 block mb-1.5">
            {t('expenses.voidReason')}
          </label>
          <AutoTextarea id="void-reason" rows={2} required maxLength={300} value={reason}
            onChange={e => setReason(e.target.value)} placeholder={t('expenses.voidReasonPlaceholder')}
            className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
        </div>

        {voidExpense.isError && (
          <div role="alert" className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-xl text-red-600">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <p className="text-xs font-medium">{getApiErrorMessage(voidExpense.error, t('common.error'))}</p>
          </div>
        )}

        <div className="flex items-center gap-4 pt-2">
          <button type="button" onClick={onClose}
            className="px-6 py-3 bg-stone-100 text-on-surface-variant rounded-xl font-bold text-[10px] tracking-[0.2em] uppercase hover:bg-stone-200 transition-all">
            {t('expenses.voidBack')}
          </button>
          <button type="submit" disabled={!isValid || voidExpense.isPending}
            className="flex-1 py-3 bg-red-600 text-white rounded-xl font-bold text-[10px] tracking-[0.2em] uppercase hover:bg-red-700 transition-all disabled:opacity-50">
            {voidExpense.isPending ? t('common.saving') : t('expenses.voidConfirm')}
          </button>
        </div>
      </form>
    </Modal>
  );
};
