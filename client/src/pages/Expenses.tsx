import React, { useState } from 'react';
import { Receipt, Plus, Settings2, Ban } from 'lucide-react';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { useExpenses, useExpenseCategories } from '../hooks/useExpenses';
import { PageLoader, PageError } from '../components/QueryLoader';
import { CreateExpenseModal } from '../components/CreateExpenseModal';
import { VoidExpenseModal } from '../components/VoidExpenseModal';
import { ExpenseCategoryManagerModal } from '../components/ExpenseCategoryManagerModal';
import type { Expense } from '../api/expenses';
import { formatDate, formatCurrency, startOfDayIso, endOfDayIso } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { TABLE_HEAD_ROW, TABLE_WRAPPER, TD, TH, ViewToggle, useStoredView } from '../components/ViewToggle';

type CategoryFilter = 'all' | string;

const VoidedNote: React.FC<{ expense: Expense }> = ({ expense }) => {
  const { t } = useTranslation();
  if (!expense.voidedAt) return null;
  return (
    <p className="text-xs font-normal text-red-700 mt-1 break-words">
      <span className="font-bold">{t('expenses.voided')}</span> · {formatDate(expense.voidedAt)}
      {expense.voidedBy && <> · {expense.voidedBy.name}</>}
      {expense.voidReason && <> · {expense.voidReason}</>}
    </p>
  );
};

const VoidButton: React.FC<{ expense: Expense; onClick: () => void }> = ({ expense, onClick }) => {
  const { t } = useTranslation();
  return (
    <button type="button" onClick={onClick} title={t('expenses.void')} aria-label={`${t('expenses.void')} — ${expense.description}`}
      className="p-2 rounded-lg text-on-surface-variant/60 hover:text-red-600 hover:bg-red-50 transition-colors">
      <Ban className="w-4 h-4" />
    </button>
  );
};

export const Expenses: React.FC = () => {
  const { t } = useTranslation();
  const { can } = useAuth();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [view, setView] = useStoredView('expenses.view');
  const [isCreateOpen, setCreateOpen] = useState(false);
  const [toVoid, setToVoid] = useState<Expense | null>(null);
  const [isCategoriesOpen, setCategoriesOpen] = useState(false);

  const { data: categories = [] } = useExpenseCategories();

  const { data, isLoading, isError } = useExpenses({
    categoryId: categoryFilter !== 'all' ? categoryFilter : undefined,
    dateFrom: dateFrom ? startOfDayIso(dateFrom) : undefined,
    dateTo:   dateTo   ? endOfDayIso(dateTo)     : undefined,
    page,
    limit: 20,
  });

  const expenses = data?.data ?? [];
  const meta      = data?.meta;

  const CATEGORY_TABS: { key: CategoryFilter; label: string }[] = [
    { key: 'all', label: t('common.all') },
    ...categories.filter(c => c.isActive).map(c => ({ key: c.id, label: c.name })),
  ];

  if (isLoading) return <PageLoader />;
  if (isError)   return <PageError />;

  return (
    <div className="space-y-8">

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-6">
        <div>
          <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('expenses.title')}</h2>
          <p className="text-[10px] text-on-surface-variant/50 font-bold uppercase tracking-[0.2em] mt-2">
            {t('expenses.count', { count: meta?.total ?? expenses.length })}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {can('expenses.manage_categories') && (
            <button
              onClick={() => setCategoriesOpen(true)}
              className="flex items-center gap-2 px-5 py-3 bg-white border border-stone-200 text-on-surface rounded-xl text-[10px] font-bold uppercase tracking-widest hover:border-primary/30 transition-all"
            >
              <Settings2 className="w-4 h-4" />
              {t('expenses.manageCategories')}
            </button>
          )}
          {can('expenses.create') && (
            <button
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-2 px-5 py-3 bg-zinc-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-black transition-all shadow-lg shadow-black/10"
            >
              <Plus className="w-4 h-4" />
              {t('expenses.record')}
            </button>
          )}
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex gap-2 flex-wrap">
          {CATEGORY_TABS.map(tab => (
            <button
              key={tab.key}
              onClick={() => { setCategoryFilter(tab.key); setPage(1); }}
              className={cn(
                'px-4 py-2 rounded-xl text-[10px] font-bold uppercase tracking-widest border transition-all',
                categoryFilter === tab.key
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-white text-on-surface-variant border-stone-200 hover:border-primary/30',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 block mb-1.5">{t('expenses.from')}</label>
            <input type="date" value={dateFrom} onChange={e => { setDateFrom(e.target.value); setPage(1); }}
              className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          </div>
          <div>
            <label className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 block mb-1.5">{t('expenses.to')}</label>
            <input type="date" value={dateTo} onChange={e => { setDateTo(e.target.value); setPage(1); }}
              className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          </div>
          {(dateFrom || dateTo) && (
            <button onClick={() => { setDateFrom(''); setDateTo(''); setPage(1); }}
              className="px-4 py-2.5 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 hover:text-primary transition-colors">
              {t('common.clear')}
            </button>
          )}
          <ViewToggle value={view} onChange={setView} />
        </div>
      </div>

      {/* ── List ── */}
      {expenses.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-16 text-center">
          <Receipt className="w-10 h-10 text-on-surface-variant/20 mx-auto mb-4 stroke-1" />
          <p className="text-sm font-medium text-on-surface-variant/50">{t('expenses.empty')}</p>
        </div>
      ) : view === 'table' ? (
        <div className={TABLE_WRAPPER}>
          <table className="w-full text-left min-w-[760px]">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className={TH}>{t('expenses.date')}</th>
                <th className={TH}>{t('expenses.description')}</th>
                <th className={TH}>{t('expenses.category')}</th>
                <th className={TH}>{t('expenses.paidFrom')}</th>
                <th className={TH}>{t('expenses.approvedBy')}</th>
                <th className={cn(TH, 'text-right')}>{t('invoice.amount')}</th>
                {can('expenses.void') && <th className={TH}><span className="sr-only">{t('expenses.void')}</span></th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {expenses.map(e => (
                <tr key={e.id} className="hover:bg-stone-50/60 transition-colors">
                  <td className={cn(TD, 'text-xs text-on-surface-variant whitespace-nowrap tabular-nums')}>{formatDate(e.incurredAt)}</td>
                  <td className={cn(TD, 'text-sm font-bold text-on-surface')}>
                    <span className={cn(e.voidedAt && 'line-through opacity-50')}>{e.description}</span>
                    <VoidedNote expense={e} />
                  </td>
                  <td className={TD}>
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 text-[9px] font-bold text-on-surface-variant/60 uppercase tracking-widest whitespace-nowrap">{e.category.name}</span>
                  </td>
                  <td className={cn(TD, 'text-xs text-on-surface-variant')}>{e.paidFrom.name}</td>
                  <td className={cn(TD, 'text-xs text-on-surface-variant')}>{e.approvedBy?.name ?? '—'}</td>
                  <td className={cn(TD, 'text-right text-sm font-bold tabular-nums whitespace-nowrap', e.voidedAt && 'line-through opacity-50')}>−{formatCurrency(e.amount)}</td>
                  {can('expenses.void') && (
                    <td className={cn(TD, 'text-right')}>{!e.voidedAt && <VoidButton expense={e} onClick={() => setToVoid(e)} />}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-3">
          {expenses.map((e, i) => (
            <motion.div
              key={e.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.03 }}
              className="bg-white rounded-2xl border border-stone-200 p-5 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-stone-50 border border-stone-200 flex items-center justify-center shrink-0">
                  <Receipt className="w-4 h-4 text-on-surface-variant/50" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className={cn('text-sm font-bold text-on-surface truncate', e.voidedAt && 'line-through opacity-50')}>{e.description}</p>
                    <span className="px-2 py-0.5 rounded-full bg-stone-100 text-[9px] font-bold text-on-surface-variant/60 uppercase tracking-widest shrink-0">
                      {e.category.name}
                    </span>
                  </div>
                  <p className="text-[10px] text-on-surface-variant/50 mt-0.5 truncate">
                    {e.paidFrom.name} · {formatDate(e.incurredAt)}
                    {e.approvedBy && <> · {e.approvedBy.name}</>}
                  </p>
                  <VoidedNote expense={e} />
                </div>
              </div>

              <div className="flex items-center gap-2 text-right shrink-0">
                <p className={cn('text-sm font-bold text-on-surface', e.voidedAt && 'line-through opacity-50')}>−{formatCurrency(e.amount)}</p>
                {can('expenses.void') && !e.voidedAt && <VoidButton expense={e} onClick={() => setToVoid(e)} />}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* ── Pagination ── */}
      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            disabled={!meta.hasPrevPage}
            onClick={() => setPage(p => p - 1)}
            className="px-4 py-2 border border-stone-200 rounded-xl text-[10px] font-bold uppercase tracking-widest disabled:opacity-40 hover:border-primary/30 transition-colors"
          >
            {t('common.prev')}
          </button>
          <span className="text-[10px] font-bold text-on-surface-variant/50">
            {t('common.page')} {meta.page} {t('common.of')} {meta.totalPages}
          </span>
          <button
            disabled={!meta.hasNextPage}
            onClick={() => setPage(p => p + 1)}
            className="px-4 py-2 border border-stone-200 rounded-xl text-[10px] font-bold uppercase tracking-widest disabled:opacity-40 hover:border-primary/30 transition-colors"
          >
            {t('common.next')} →
          </button>
        </div>
      )}

      <CreateExpenseModal isOpen={isCreateOpen} onClose={() => setCreateOpen(false)} />
      {toVoid && <VoidExpenseModal expense={toVoid} onClose={() => setToVoid(null)} />}
      <ExpenseCategoryManagerModal isOpen={isCategoriesOpen} onClose={() => setCategoriesOpen(false)} />
    </div>
  );
};
