import React, { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Lock, AlertCircle, AlertTriangle, Check, RotateCcw, Info, LogIn, LogOut, ArrowRightLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../lib/apiError';
import { formatCurrency, formatDate, formatDateTime } from '../lib/format';
import { CashClosing as CashClosingData, DeclaredLine } from '../api/cashClosings';
import {
  useCashClosing, useCountCashClosing, useSubmitCashClosing, useRecountCashClosing, useValidateCashClosing,
} from '../hooks/useCashClosings';
import { PageLoader, PageError } from '../components/QueryLoader';
import { ConfirmModal } from '../components/ConfirmModal';
import { ClosingStatusBadge, DifferenceValue } from '../components/cash/CashClosingBits';

// « 95 000 », « 95.000 », « 95000 » → 95000.
const parseAmount = (value: string): number | null => {
  const digits = value.replace(/[\s.,]/g, '');
  if (!/^\d+$/.test(digits)) return null;
  return Number(digits);
};

const Figure: React.FC<{ label: string; children: React.ReactNode; strong?: boolean }> = ({ label, children, strong }) => (
  <div className={cn('min-w-0 rounded-xl px-4 py-3', strong ? 'bg-stone-100' : 'bg-stone-50')}>
    <p className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/50">{label}</p>
    <p className="mt-1 font-mono text-base sm:text-lg font-bold text-on-surface tabular-nums truncate">{children}</p>
  </div>
);

const amountOrDash = (n: number | null) => (n == null ? '—' : formatCurrency(n));

export const CashClosing: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  const { t } = useTranslation();
  const { can } = useAuth();
  const { data: closing, isLoading, isError } = useCashClosing(id);
  const countMutation = useCountCashClosing();
  const submitMutation = useSubmitCashClosing();
  const recountMutation = useRecountCashClosing();
  const validateMutation = useValidateCashClosing();

  const [amount, setAmount]   = useState('');
  const [comment, setComment] = useState('');
  const [confirm, setConfirm] = useState<'validate' | 'recount' | null>(null);
  const [apiError, setApiError] = useState('');

  if (isLoading) return <PageLoader />;
  if (isError || !closing) return <PageError />;

  const onError = (err: unknown) => setApiError(getApiErrorMessage(err, t('common.error')));
  const isImport = closing.source === 'import';
  const isDraft = closing.source === 'app' && closing.status === 'draft';
  const counted = closing.cutoffAt != null;
  const canValidate = can('cash.validate');
  const parsedAmount = parseAmount(amount);
  const needsComment = closing.difference != null && closing.difference !== 0;

  const saveCount = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedAmount == null) return;
    setApiError('');
    countMutation.mutate({ id: closing.id, countedBalance: parsedAmount }, { onSuccess: () => setAmount(''), onError });
  };

  const submit = () => {
    setApiError('');
    submitMutation.mutate({ id: closing.id, comment: comment.trim() || undefined }, { onError });
  };

  const runConfirm = () => {
    setApiError('');
    const mutation = confirm === 'validate' ? validateMutation : recountMutation;
    mutation.mutate(closing.id, {
      onSuccess: () => setConfirm(null),
      onError: (err) => { setConfirm(null); onError(err); },
    });
  };

  return (
    <div className="space-y-6 sm:space-y-8 pb-12 max-w-4xl">
      <Link to={`/treasury/closings${closing.businessDate ? `?date=${closing.businessDate}` : ''}`}
        className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/60 hover:text-primary">
        <ArrowLeft className="w-4 h-4" /> {t('cashClosing.back')}
      </Link>

      {/* ── En-tête ── */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none w-full sm:w-auto">{closing.account.name}</h2>
          <ClosingStatusBadge closing={closing} />
        </div>
        <p className="text-xs text-on-surface-variant/60">
          {closing.number} · {formatDate(closing.businessDate)}
          {closing.cutoffAt && <> · {t('cashClosing.countedAt', { date: formatDateTime(closing.cutoffAt), name: closing.countedBy?.name ?? '—' })}</>}
          {closing.validatedAt && <> · {t('cashClosing.validatedBy', { date: formatDateTime(closing.validatedAt), name: closing.validatedBy?.name ?? '—' })}</>}
        </p>
      </div>

      {isImport && (
        <div className="flex items-start gap-3 p-4 bg-violet-50 border border-violet-100 rounded-2xl text-violet-900">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed">{t('cashClosing.importNotice')}</p>
        </div>
      )}

      {apiError && (
        <div className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-xl text-red-600">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">{apiError}</p>
        </div>
      )}

      {/* ── Comptage ── */}
      {isDraft && (
        <form onSubmit={saveCount} className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow p-5 sm:p-8 space-y-4">
          <label htmlFor="counted" className="block text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">
            {counted ? t('cashClosing.recountLabel') : t('cashClosing.countLabel')}
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input id="counted" inputMode="numeric" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)}
              placeholder={t('cashClosing.amountPlaceholder')}
              className="flex-1 h-14 px-5 bg-stone-50 border border-stone-200 rounded-xl font-mono text-xl text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
            <button type="submit" disabled={parsedAmount == null || countMutation.isPending}
              className="h-14 px-8 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-[0.2em] hover:bg-primary-container disabled:opacity-40">
              {countMutation.isPending ? t('common.saving') : t('cashClosing.saveCount')}
            </button>
          </div>
          {amount && parsedAmount == null && <p className="text-xs text-red-600">{t('cashClosing.invalidAmount')}</p>}
          {closing.figuresHidden && (
            <p className="flex items-center gap-2 text-xs text-on-surface-variant/70">
              <Lock className="w-3.5 h-3.5 shrink-0" /> {t('cashClosing.blindHint')}
            </p>
          )}
        </form>
      )}

      {/* ── Montants ── */}
      {!closing.figuresHidden && (
        <section className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow p-5 sm:p-8 space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <Figure label={t('cashClosing.opening')}>{amountOrDash(closing.openingBalance)}</Figure>
            <Figure label={t('cashClosing.totalIn')}>{amountOrDash(closing.totalIn)}</Figure>
            <Figure label={t('cashClosing.totalOut')}>{amountOrDash(closing.totalOut)}</Figure>
            <Figure label={t('cashClosing.expected')} strong>{amountOrDash(closing.expectedBalance)}</Figure>
            <Figure label={t('cashClosing.counted')} strong>{amountOrDash(closing.countedBalance)}</Figure>
            <Figure label={t('cashClosing.difference')} strong><DifferenceValue value={closing.difference} /></Figure>
          </div>
          {closing.drift != null && (
            <p className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-100 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0" /> {t('cashClosing.drift', { amount: formatCurrency(closing.drift) })}
            </p>
          )}
          {closing.status === 'validated' && !isImport && (
            <p className="text-xs text-on-surface-variant/70">
              {closing.adjustmentEntryId ? t('cashClosing.adjustmentPosted') : t('cashClosing.noAdjustment')}
            </p>
          )}
          {closing.comment && (
            <div className="text-sm text-on-surface bg-stone-50 rounded-xl p-4">
              <p className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/50 mb-1">
                {isImport ? t('cashClosing.managerRemark') : t('cashClosing.comment')}
              </p>
              {closing.comment}
            </div>
          )}
        </section>
      )}

      {/* ── Soumission ── */}
      {isDraft && counted && (
        <section className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow p-5 sm:p-8 space-y-4">
          <label htmlFor="comment" className="block text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">
            {needsComment ? t('cashClosing.commentRequired') : t('cashClosing.commentOptional')}
          </label>
          <textarea id="comment" rows={3} value={comment} onChange={e => setComment(e.target.value)}
            placeholder={t('cashClosing.commentPlaceholder')}
            className="w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          <button onClick={submit} disabled={(needsComment && !comment.trim()) || submitMutation.isPending}
            className="w-full sm:w-auto px-8 py-3.5 bg-zinc-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-[0.2em] hover:bg-black disabled:opacity-40">
            {submitMutation.isPending ? t('common.saving') : t('cashClosing.submit')}
          </button>
        </section>
      )}

      {/* ── Validation ── */}
      {closing.source === 'app' && closing.status === 'submitted' && (
        canValidate ? (
          <div className="flex flex-col sm:flex-row gap-3">
            <button onClick={() => setConfirm('validate')}
              className="flex items-center justify-center gap-2 px-8 py-3.5 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-[0.2em] hover:bg-primary-container">
              <Check className="w-4 h-4" /> {t('cashClosing.validate')}
            </button>
            <button onClick={() => setConfirm('recount')}
              className="flex items-center justify-center gap-2 px-8 py-3.5 bg-stone-100 text-on-surface-variant rounded-xl text-[10px] font-bold uppercase tracking-[0.2em] hover:bg-stone-200">
              <RotateCcw className="w-4 h-4" /> {t('cashClosing.requestRecount')}
            </button>
          </div>
        ) : (
          <p className="text-xs text-on-surface-variant/70">{t('cashClosing.awaitingValidation')}</p>
        )
      )}

      {/* ── Mouvements (application) ── */}
      {!isImport && !closing.figuresHidden && closing.movements.length > 0 && <Movements closing={closing} />}

      {/* ── Historique importé ── */}
      {isImport && <DeclaredLines lines={closing.declaredLines} />}
      {isImport && closing.importWarnings.length > 0 && (
        <section className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow p-5 sm:p-8 space-y-3">
          <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-amber-700">{t('cashClosing.anomalies')}</h3>
          <ul className="space-y-2">
            {closing.importWarnings.map(w => (
              <li key={w} className="flex items-start gap-2 text-xs text-on-surface-variant">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-500 mt-0.5" /> {w}
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmModal
        isOpen={confirm !== null}
        onClose={() => setConfirm(null)}
        onConfirm={runConfirm}
        title={confirm === 'validate' ? t('cashClosing.confirmValidateTitle') : t('cashClosing.confirmRecountTitle')}
        message={confirm === 'validate'
          ? (closing.difference ? t('cashClosing.confirmValidateWithGap', { gap: formatCurrency(Math.abs(closing.difference)) }) : t('cashClosing.confirmValidate'))
          : t('cashClosing.confirmRecount')}
        variant="warning"
        isPending={validateMutation.isPending || recountMutation.isPending}
      />
    </div>
  );
};

const Movements: React.FC<{ closing: CashClosingData }> = ({ closing }) => {
  const { t } = useTranslation();
  return (
    <section className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow overflow-hidden">
      <div className="p-5 sm:p-8 pb-4 sm:pb-4 space-y-3">
        <h3 className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">{t('cashClosing.movements')}</h3>
        <div className="flex flex-wrap gap-2">
          {closing.groups.map(g => (
            <span key={g.nature} className="px-3 py-1.5 rounded-full bg-stone-50 border border-stone-100 text-[10px] font-bold text-on-surface-variant">
              {t(`cashClosing.nature.${g.nature}`)} · {formatCurrency(g.totalIn - g.totalOut)}
            </span>
          ))}
        </div>
      </div>
      <ul className="divide-y divide-stone-100">
        {closing.movements.map(m => (
          <li key={m.id} className="px-5 sm:px-8 py-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm text-on-surface truncate">{m.memo ?? t(`cashClosing.nature.${m.nature}`)}</p>
              <p className="text-[10px] text-on-surface-variant/50 font-mono">
                {formatDateTime(m.date)} · {m.number}{m.postedBy && ` · ${m.postedBy.name}`}
              </p>
            </div>
            <p className={cn('shrink-0 font-mono text-sm font-bold tabular-nums', m.amountIn > 0 ? 'text-emerald-700' : 'text-red-600')}>
              {m.amountIn > 0 ? `+${formatCurrency(m.amountIn)}` : `−${formatCurrency(m.amountOut)}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
};

const DIRECTION_ICON = { RECEIPT: LogIn, EXPENSE: LogOut, HANDOVER: ArrowRightLeft } as const;

const DeclaredLines: React.FC<{ lines: DeclaredLine[] }> = ({ lines }) => {
  const { t } = useTranslation();
  if (!lines.length) return null;
  return (
    <section className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow overflow-hidden">
      <h3 className="p-5 sm:p-8 pb-3 sm:pb-3 text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface-variant/60">{t('cashClosing.declaredLines')}</h3>
      <ul className="divide-y divide-stone-100">
        {lines.map(l => {
          const Icon = DIRECTION_ICON[l.direction];
          return (
            <li key={l.id} className="px-5 sm:px-8 py-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <Icon className={cn('w-4 h-4 shrink-0 mt-0.5', l.direction === 'RECEIPT' ? 'text-emerald-600' : 'text-amber-600')} />
                <div className="min-w-0">
                  <p className="text-sm text-on-surface">{l.label}</p>
                  <p className="text-[10px] text-on-surface-variant/50">{t(`cashClosing.direction.${l.direction}`)}</p>
                </div>
              </div>
              <p className="shrink-0 font-mono text-sm font-bold tabular-nums text-on-surface">{l.amount == null ? '—' : formatCurrency(l.amount)}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
};
