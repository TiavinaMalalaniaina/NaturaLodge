import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Lock, Vault, AlertCircle, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import { getApiErrorMessage } from '../lib/apiError';
import { addDaysToLocalStr, formatCurrency, formatDate } from '../lib/format';
import { CashDailyRow } from '../api/cashClosings';
import { useCashDailyReport, useOpenCashClosing } from '../hooks/useCashClosings';
import { PageLoader, PageError } from '../components/QueryLoader';
import { ClosingStatusBadge, DifferenceValue } from '../components/cash/CashClosingBits';
import { TABLE_HEAD_ROW, TABLE_WRAPPER, TD, TH, ViewToggle, useStoredView } from '../components/ViewToggle';
import { cn } from '../lib/utils';

export const CashClosings: React.FC = () => {
  const { t } = useTranslation();
  const { can } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const requested = params.get('date') ?? undefined;
  const { data: report, isLoading, isError } = useCashDailyReport(requested);
  const openClosing = useOpenCashClosing();
  const [apiError, setApiError] = useState('');
  const [view, setView] = useStoredView('cashClosings.view');

  if (isLoading) return <PageLoader />;
  if (isError || !report) return <PageError />;

  const isToday = report.date === report.today;
  const goTo = (date: string) => setParams(date === report.today ? {} : { date });

  const start = (row: CashDailyRow) => {
    setApiError('');
    if (row.closing) { navigate(`/treasury/closings/${row.closing.id}`); return; }
    openClosing.mutate(row.account.id, {
      onSuccess: (closing) => navigate(`/treasury/closings/${closing.id}`),
      onError: (err) => setApiError(getApiErrorMessage(err, t('common.error'))),
    });
  };

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-5">
        <div>
          <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('cashClosing.title')}</h2>
          <p className="text-[10px] text-on-surface-variant/50 font-bold uppercase tracking-[0.2em] mt-2">{t('cashClosing.subtitle')}</p>
        </div>
        {report.canViewReports && (
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button onClick={() => goTo(addDaysToLocalStr(report.date, -1))} aria-label={t('cashClosing.previousDay')}
              className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full border border-stone-200 bg-white hover:bg-stone-50">
              <ChevronLeft className="w-4 h-4 text-on-surface-variant" />
            </button>
            <input type="date" value={report.date} max={report.today} onChange={e => e.target.value && goTo(e.target.value)}
              aria-label={t('cashClosing.date')}
              className="flex-1 sm:flex-none h-9 px-3 bg-white border border-stone-200 rounded-xl text-sm text-on-surface focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none" />
            <button onClick={() => goTo(addDaysToLocalStr(report.date, 1))} disabled={isToday} aria-label={t('cashClosing.nextDay')}
              className="w-9 h-9 shrink-0 flex items-center justify-center rounded-full border border-stone-200 bg-white hover:bg-stone-50 disabled:opacity-30">
              <ChevronRight className="w-4 h-4 text-on-surface-variant" />
            </button>
            {!isToday && (
              <button onClick={() => goTo(report.today)}
                className="shrink-0 px-3 h-9 rounded-xl bg-stone-100 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant hover:bg-stone-200">
                {t('cashClosing.today')}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-on-surface-variant">
          {isToday ? t('cashClosing.reportOfToday', { date: formatDate(report.date) }) : t('cashClosing.reportOf', { date: formatDate(report.date) })}
        </p>
        <ViewToggle value={view} onChange={setView} />
      </div>

      {apiError && (
        <div className="flex items-center gap-3 p-3 bg-red-50 border border-red-100 rounded-xl text-red-600">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <p className="text-xs font-medium">{apiError}</p>
        </div>
      )}

      {report.rows.length === 0 ? (
        <div className="py-16 text-center text-on-surface-variant/50">
          <Vault className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="font-display italic text-xl">{t('cashClosing.noDrawer')}</p>
        </div>
      ) : view === 'table' ? (
        <div className={TABLE_WRAPPER}>
          <table className="w-full text-left min-w-[980px]">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className={TH}>{t('cashClosing.drawer')}</th>
                <th className={TH}>{t('common.columns.number')}</th>
                <th className={TH}>{t('common.columns.status')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.opening')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.totalIn')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.totalOut')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.expected')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.counted')}</th>
                <th className={cn(TH, 'text-right')}>{t('cashClosing.difference')}</th>
                <th className={TH}><span className="sr-only">{t('common.columns.actions')}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {report.rows.map(row => {
                const c = row.closing;
                const actionable = isToday && can('cash.count') && (!c || (c.source === 'app' && c.status !== 'validated'));
                const money = (value: number | null) => <td className={cn(TD, 'text-right font-mono text-sm tabular-nums whitespace-nowrap')}>{value == null ? '—' : formatCurrency(value)}</td>;
                return (
                  <tr key={row.account.id} className="hover:bg-stone-50/60 transition-colors">
                    <td className={TD}>
                      <p className="text-sm font-bold text-on-surface">{row.account.name}</p>
                      <p className="text-[10px] font-mono text-on-surface-variant/50">{row.account.code}</p>
                    </td>
                    <td className={cn(TD, 'text-xs font-mono text-on-surface-variant whitespace-nowrap')}>{c?.number ?? '—'}</td>
                    <td className={TD}><ClosingStatusBadge closing={c} /></td>
                    {c && !c.figuresHidden ? (
                      <>
                        {money(c.openingBalance)}{money(c.totalIn)}{money(c.totalOut)}{money(c.expectedBalance)}{money(c.countedBalance)}
                        <td className={cn(TD, 'text-right font-mono text-sm font-bold tabular-nums whitespace-nowrap')}><DifferenceValue value={c.difference} /></td>
                      </>
                    ) : (
                      <td colSpan={6} className={cn(TD, 'text-xs text-on-surface-variant/70')}>
                        {c ? (
                          <span className="flex items-center gap-2"><Lock className="w-3.5 h-3.5 shrink-0" /> {t('cashClosing.blindHint')}</span>
                        ) : row.endOfDayBalance != null
                          ? t(isToday ? 'cashClosing.ledgerBalanceNow' : 'cashClosing.ledgerBalanceEndOfDay', { amount: formatCurrency(row.endOfDayBalance) })
                          : t('cashClosing.notClosedYet')}
                      </td>
                    )}
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {c && !actionable && (
                        <Link to={`/treasury/closings/${c.id}`}
                          className="inline-flex items-center gap-1.5 px-3 py-2 bg-stone-100 text-on-surface-variant rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-stone-200">
                          {t('cashClosing.view')} <ArrowRight className="w-3.5 h-3.5" />
                        </Link>
                      )}
                      {actionable && (
                        <button onClick={() => start(row)} disabled={openClosing.isPending}
                          className="inline-flex items-center gap-2 px-3 py-2 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-primary-container disabled:opacity-50">
                          <Vault className="w-3.5 h-3.5" /> {c ? t('cashClosing.resume') : t('cashClosing.close')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
          {report.rows.map(row => {
            const c = row.closing;
            const actionable = isToday && can('cash.count') && (!c || (c.source === 'app' && c.status !== 'validated'));
            const figures: [string, number | null][] = c ? [
              [t('cashClosing.opening'),  c.openingBalance],
              [t('cashClosing.totalIn'),  c.totalIn],
              [t('cashClosing.totalOut'), c.totalOut],
              [t('cashClosing.expected'), c.expectedBalance],
              [t('cashClosing.counted'),  c.countedBalance],
            ] : [];
            return (
              <div key={row.account.id} className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200/60 organic-shadow p-5 sm:p-6 space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-display italic text-xl text-on-surface truncate">{row.account.name}</p>
                    <p className="text-[10px] font-mono text-on-surface-variant/50">{row.account.code}{c && ` · ${c.number}`}</p>
                  </div>
                  <ClosingStatusBadge closing={c} />
                </div>

                {c ? (
                  c.figuresHidden ? (
                    <p className="flex items-center gap-2 text-xs text-on-surface-variant/70 bg-stone-50 rounded-xl p-3">
                      <Lock className="w-3.5 h-3.5 shrink-0" /> {t('cashClosing.blindHint')}
                    </p>
                  ) : (
                    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
                      {figures.map(([label, value]) => (
                        <div key={label} className="min-w-0">
                          <dt className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/40">{label}</dt>
                          <dd className="font-mono text-sm font-bold text-on-surface tabular-nums truncate">{value == null ? '—' : formatCurrency(value)}</dd>
                        </div>
                      ))}
                      <div className="min-w-0">
                        <dt className="text-[9px] font-bold uppercase tracking-widest text-on-surface-variant/40">{t('cashClosing.difference')}</dt>
                        <dd className="font-mono text-sm font-bold tabular-nums"><DifferenceValue value={c.difference} /></dd>
                      </div>
                    </dl>
                  )
                ) : (
                  <p className="text-xs text-on-surface-variant/70">
                    {row.endOfDayBalance != null
                      ? t(isToday ? 'cashClosing.ledgerBalanceNow' : 'cashClosing.ledgerBalanceEndOfDay', { amount: formatCurrency(row.endOfDayBalance) })
                      : t('cashClosing.notClosedYet')}
                  </p>
                )}

                <div className="flex items-center justify-end gap-2">
                  {c && !actionable && (
                    <Link to={`/treasury/closings/${c.id}`}
                      className="flex items-center gap-1.5 px-4 py-2.5 bg-stone-100 text-on-surface-variant rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-stone-200">
                      {t('cashClosing.view')} <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                  {actionable && (
                    <button onClick={() => start(row)} disabled={openClosing.isPending}
                      className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-primary-container disabled:opacity-50 shadow-lg shadow-primary/10">
                      <Vault className="w-4 h-4" /> {c ? t('cashClosing.resume') : t('cashClosing.close')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
