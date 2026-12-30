import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, LogIn, LogOut, BedDouble, LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { addDaysToLocalStr, formatCurrency } from '../lib/format';
import { EFFECTIVE_STATUS_CLASS, EFFECTIVE_STATUS_I18N_KEY } from '../lib/bookingStatus';
import { PAYMENT_STATUS_CLASS } from '../lib/statusColors';
import { DailyAccount, DailyOverview as Overview, DailyStay } from '../api/dailyOverview';
import { useDailyOverview } from '../hooks/useDailyOverview';
import { PageLoader, PageError } from '../components/QueryLoader';
import { TABLE_HEAD_ROW, TABLE_WRAPPER, TD, TH } from '../components/ViewToggle';

type Reservations = NonNullable<Overview['reservations']>;
type Treasury = NonNullable<Overview['treasury']>;
type Expenses = NonNullable<Overview['expenses']>;

const CARD = 'bg-white rounded-2xl border border-stone-200';
const BADGE = 'px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap';
const ROUND_BUTTON = 'w-10 h-10 shrink-0 flex items-center justify-center rounded-full border border-stone-200 bg-white hover:bg-stone-50';

const MUTED = 'text-on-surface-variant';
const MUTED_ON_PRIMARY = 'text-white/80';

const PAGES = { reservations: '/reservations', treasury: '/treasury', expenses: '/expenses' };

const asDate = (day: string) => new Date(`${day}T00:00:00`);
const signed = (n: number) => `${n > 0 ? '+' : ''}${formatCurrency(n)}`;
const sum = (accounts: DailyAccount[], pick: (a: DailyAccount) => number) => accounts.reduce((s, a) => s + pick(a), 0);

const SectionTitle: React.FC<{ title: string; to: string; linkLabel: string }> = ({ title, to, linkLabel }) => (
  <div className="flex items-baseline justify-between gap-4 mb-3">
    <h3 className="text-lg font-semibold text-on-surface">{title}</h3>
    <Link to={to} className="flex items-center gap-1 text-sm font-medium text-primary hover:underline underline-offset-2 whitespace-nowrap">
      {linkLabel} <ArrowRight className="w-4 h-4" aria-hidden />
    </Link>
  </div>
);

const WeekStrip: React.FC<{ data: Reservations; selected: string; today: string; onSelect: (day: string) => void }> = ({ data, selected, today, onSelect }) => {
  const { t, i18n } = useTranslation();
  return (
    <div className="grid grid-cols-7 gap-1.5 sm:gap-3">
      {data.week.map(d => {
        const active = d.date === selected;
        const muted = active ? MUTED_ON_PRIMARY : MUTED;
        return (
          <button key={d.date} type="button" onClick={() => onSelect(d.date)} aria-pressed={active}
            aria-label={t('daily.dayLabel', {
              date: asDate(d.date).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long' }),
              taken: d.takenRooms, total: data.totalRooms, arrivals: d.arrivals, departures: d.departures,
            })}
            className={cn('min-w-0 py-2.5 px-1 sm:p-3 rounded-xl border text-center transition-colors',
              active ? 'bg-primary border-primary text-white' : 'bg-white border-stone-200 text-on-surface hover:border-primary/40',
              !active && d.date === today && 'border-primary')}>
            <span className={cn('block text-xs truncate', muted)}>{asDate(d.date).toLocaleDateString(i18n.language, { weekday: 'short' })}</span>
            <span className="block text-lg font-semibold tabular-nums">{asDate(d.date).getDate()}</span>
            <span className={cn('block text-xs tabular-nums', muted)}>{d.takenRooms}/{data.totalRooms}</span>
            <span className={cn('hidden sm:flex justify-center gap-3 mt-1 text-xs tabular-nums', muted)}>
              <span className="flex items-center gap-1"><LogIn className="w-3 h-3" aria-hidden />{d.arrivals}</span>
              <span className="flex items-center gap-1"><LogOut className="w-3 h-3" aria-hidden />{d.departures}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
};

const StayList: React.FC<{ title: string; icon: LucideIcon; stays: DailyStay[]; emptyText: string }> = ({ title, icon: Icon, stays, emptyText }) => {
  const { t, i18n } = useTranslation();
  const short = (day: string) => asDate(day).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' });
  return (
    <section className={cn(CARD, 'overflow-hidden')}>
      <h4 className="flex items-center gap-2 px-4 py-3 border-b border-stone-100 text-sm font-semibold text-on-surface">
        <Icon className="w-4 h-4 text-primary" aria-hidden /> {title}
        <span className="ml-auto tabular-nums text-on-surface-variant">{stays.length}</span>
      </h4>
      {stays.length === 0 ? <p className="px-4 py-5 text-sm text-on-surface-variant">{emptyText}</p> : (
        <ul className="divide-y divide-stone-100">
          {stays.map(s => (
            <li key={s.id}>
              <Link to={`/reservations/${s.id}`} className="block px-4 py-3 hover:bg-stone-50 transition-colors">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-on-surface break-words min-w-0">{s.guest.name}</span>
                  <span className="text-sm font-semibold text-on-surface shrink-0 max-w-[50%] text-right">{t('daily.room', { rooms: s.rooms.join(', ') })}</span>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5">
                  <span className="text-xs text-on-surface-variant tabular-nums mr-auto">{short(s.arrival)} → {short(s.departure)}</span>
                  <span className={cn(BADGE, EFFECTIVE_STATUS_CLASS[s.effectiveStatus])}>{t(EFFECTIVE_STATUS_I18N_KEY[s.effectiveStatus])}</span>
                  <span className={cn(BADGE, PAYMENT_STATUS_CLASS[s.paymentStatus])}>{t(`invoice.status_${s.paymentStatus}`)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};

const ReservationsSection: React.FC<{ data: Reservations; date: string; today: string; onSelect: (day: string) => void }> = ({ data, date, today, onSelect }) => {
  const { t } = useTranslation();
  return (
    <section>
      <SectionTitle title={t('nav.reservations')} to={PAGES.reservations} linkLabel={t('daily.seeAll')} />
      <WeekStrip data={data} selected={date} today={today} onSelect={onSelect} />
      <p className="text-sm text-on-surface-variant mt-3 mb-4">
        {t('daily.roomsTaken', { taken: data.takenRooms, total: data.totalRooms })}
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
        <StayList title={t('daily.arrivals')}   icon={LogIn}     stays={data.arrivals}   emptyText={t('daily.noArrivals')} />
        <StayList title={t('daily.departures')} icon={LogOut}    stays={data.departures} emptyText={t('daily.noDepartures')} />
        <StayList title={t('daily.staying')}    icon={BedDouble} stays={data.staying}    emptyText={t('daily.noStaying')} />
      </div>
    </section>
  );
};

const TreasurySection: React.FC<{ data: Treasury; isToday: boolean }> = ({ data, isToday }) => {
  const { t } = useTranslation();
  const { accounts } = data;
  const closingLabel = t(isToday ? 'daily.balanceNow' : 'daily.balanceEnd');
  const rows = accounts.length > 1
    ? [...accounts, { id: 'total', code: '', name: t('common.total'), opening: sum(accounts, a => a.opening), totalIn: sum(accounts, a => a.totalIn), totalOut: sum(accounts, a => a.totalOut), transfers: sum(accounts, a => a.transfers), closing: sum(accounts, a => a.closing) }]
    : accounts;
  const hasTransfers = accounts.some(a => a.transfers !== 0);

  return (
    <section>
      <SectionTitle title={t('nav.treasury')} to={PAGES.treasury} linkLabel={t('daily.seeAll')} />
      {data.isFuture || accounts.length === 0 ? (
        <p className={cn(CARD, 'px-4 py-5 text-sm text-on-surface-variant')}>{t(data.isFuture ? 'daily.treasuryFuture' : 'daily.noAccount')}</p>
      ) : (
        <>
          <ul className={cn(CARD, 'md:hidden divide-y divide-stone-100')}>
            {rows.map(a => (
              <li key={a.id} className={cn('px-4 py-3', a.id === 'total' && 'bg-stone-50 rounded-b-2xl')}>
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-semibold text-on-surface min-w-0">{a.name}</span>
                  <span className="text-base font-semibold text-on-surface tabular-nums whitespace-nowrap">{formatCurrency(a.closing)}</span>
                </p>
                <p className="flex flex-wrap gap-x-4 gap-y-0.5 mt-1 text-xs text-on-surface-variant tabular-nums">
                  <span>{t('daily.balanceStart')} {formatCurrency(a.opening)}</span>
                  {a.totalIn > 0 && <span className="text-teal-700">{t('daily.moneyIn')} {signed(a.totalIn)}</span>}
                  {a.totalOut > 0 && <span className="text-red-700">{t('daily.moneyOut')} {signed(-a.totalOut)}</span>}
                  {a.transfers !== 0 && <span>{t('daily.transfers')} {signed(a.transfers)}</span>}
                </p>
              </li>
            ))}
          </ul>
          <div className={cn(TABLE_WRAPPER, 'hidden md:block')}>
            <table className="w-full text-left">
              <thead>
                <tr className={TABLE_HEAD_ROW}>
                  <th className={TH}>{t('daily.account')}</th>
                  <th className={cn(TH, 'text-right')}>{t('daily.balanceStart')}</th>
                  <th className={cn(TH, 'text-right')}>{t('daily.moneyIn')}</th>
                  <th className={cn(TH, 'text-right')}>{t('daily.moneyOut')}</th>
                  {hasTransfers && <th className={cn(TH, 'text-right')}>{t('daily.transfers')}</th>}
                  <th className={cn(TH, 'text-right')}>{closingLabel}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 text-sm tabular-nums">
                {rows.map(a => (
                  <tr key={a.id} className={cn(a.id === 'total' && 'bg-stone-50 font-semibold')}>
                    <td className={cn(TD, 'text-on-surface')}>{a.name}</td>
                    <td className={cn(TD, 'text-right text-on-surface-variant')}>{formatCurrency(a.opening)}</td>
                    <td className={cn(TD, 'text-right', a.totalIn > 0 ? 'text-teal-700' : 'text-on-surface-variant')}>{signed(a.totalIn)}</td>
                    <td className={cn(TD, 'text-right', a.totalOut > 0 ? 'text-red-700' : 'text-on-surface-variant')}>{signed(a.totalOut > 0 ? -a.totalOut : 0)}</td>
                    {hasTransfers && <td className={cn(TD, 'text-right text-on-surface-variant')}>{signed(a.transfers)}</td>}
                    <td className={cn(TD, 'text-right font-semibold text-on-surface')}>{formatCurrency(a.closing)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
};

const ExpensesSection: React.FC<{ data: Expenses }> = ({ data }) => {
  const { t } = useTranslation();
  return (
    <section>
      <SectionTitle title={t('nav.expenses')} to={PAGES.expenses} linkLabel={t('daily.seeAll')} />
      <div className={cn(CARD, 'overflow-hidden')}>
        {data.items.length === 0 ? <p className="px-4 py-5 text-sm text-on-surface-variant">{t('daily.noExpenses')}</p> : (
          <>
            <ul className="divide-y divide-stone-100">
              {data.items.map(e => (
                <li key={e.id} className="px-4 py-3 flex items-baseline justify-between gap-4">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-on-surface break-words">{e.description}</span>
                    <span className="block text-xs text-on-surface-variant mt-0.5">{e.category.name} · {e.paidFrom.name}</span>
                  </span>
                  <span className="text-sm font-semibold text-on-surface tabular-nums whitespace-nowrap">{formatCurrency(e.amount)}</span>
                </li>
              ))}
            </ul>
            <p className="px-4 py-3 bg-stone-50 border-t border-stone-100 flex justify-between gap-4 text-sm font-semibold text-on-surface">
              {t('common.total')} <span className="tabular-nums">{formatCurrency(data.total)}</span>
            </p>
          </>
        )}
      </div>
    </section>
  );
};

export const DailyOverview: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const requested = params.get('date') ?? undefined;
  const { data, isLoading, isError, isPlaceholderData } = useDailyOverview(requested);

  if (isLoading) return <PageLoader />;
  if (isError || !data) return <PageError />;

  const { today } = data;
  const date = requested ?? today;
  const isToday = date === today;
  const goTo = (day: string) => setParams(day === today ? {} : { date: day });
  const nothing = !data.reservations && !data.treasury && !data.expenses;

  return (
    <div className="space-y-8 pb-12">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-5">
        <div>
          <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('daily.title')}</h2>
          <p className="text-sm text-on-surface-variant mt-2 first-letter:uppercase">
            {asDate(date).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
          </p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button type="button" onClick={() => goTo(addDaysToLocalStr(date, -1))} aria-label={t('daily.previousDay')} className={ROUND_BUTTON}>
            <ChevronLeft className="w-4 h-4 text-on-surface-variant" />
          </button>
          <input type="date" value={date} onChange={e => e.target.value && goTo(e.target.value)} aria-label={t('common.columns.date')}
            className="flex-1 min-w-0 sm:flex-none h-10 px-3 bg-white border border-stone-200 rounded-xl text-sm text-on-surface focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none" />
          <button type="button" onClick={() => goTo(addDaysToLocalStr(date, 1))} aria-label={t('daily.nextDay')} className={ROUND_BUTTON}>
            <ChevronRight className="w-4 h-4 text-on-surface-variant" />
          </button>
          {!isToday && (
            <button type="button" onClick={() => goTo(today)} className="shrink-0 px-3 h-10 rounded-xl bg-stone-100 text-sm font-medium text-on-surface hover:bg-stone-200">
              {t('daily.today')}
            </button>
          )}
        </div>
      </div>

      {nothing ? (
        <div className={cn(CARD, 'p-12 text-center text-on-surface-variant')}>
          <CalendarDays className="w-10 h-10 mx-auto mb-3 opacity-30" aria-hidden />
          <p className="text-sm">{t('daily.nothing')}</p>
        </div>
      ) : (
        <div aria-busy={isPlaceholderData} className={cn('space-y-10 transition-opacity', isPlaceholderData && 'opacity-50')}>
          {data.reservations && <ReservationsSection data={data.reservations} date={date} today={today} onSelect={goTo} />}
          {data.treasury && <TreasurySection data={data.treasury} isToday={isToday} />}
          {data.expenses && <ExpensesSection data={data.expenses} />}
        </div>
      )}
    </div>
  );
};
