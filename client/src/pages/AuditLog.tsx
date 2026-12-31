import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle, BadgeCheck, BedDouble, Boxes, CalendarDays, ChevronDown, Globe, KeyRound, ListTodo, LucideIcon,
  Receipt, Settings2, ShieldAlert, UserRound, Users, Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { useAuditLogs, useAuditLogAuthors, useAuditLogResourceTypes } from '../hooks/useAuditLogs';
import { PageLoader, PageError } from '../components/QueryLoader';
import { addDaysToLocalStr, dateToLocalStr, endOfDayIso, formatDateTime, startOfDayIso, todayLocalStr } from '../lib/format';
import { AuditFact, auditAuthor, auditFacts, auditRefusal, auditTargetPath, auditTitle } from '../lib/auditEntry';
import { AuditLogEntry } from '../api/auditLogs';
import { TABLE_HEAD_ROW, TABLE_WRAPPER, TD, TH, ViewToggle, useStoredView } from '../components/ViewToggle';

const ICONS: Record<string, LucideIcon> = {
  auth: KeyRound, bookings: CalendarDays, guests: UserRound, rooms: BedDouble, 'room-types': BedDouble,
  invoices: Receipt, expenses: Wallet, ledger: Wallet, 'cash-closings': Wallet, inventory: Boxes, tasks: ListTodo, 'task-templates': ListTodo,
  staff: Users, roles: BadgeCheck, permissions: BadgeCheck, public: Globe, 'website-requests': Globe,
};

const MAX_INLINE_FACTS = 4;
const FIELD_LABEL = 'text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/70 block mb-1.5';
const FIELD_INPUT = 'w-full min-w-0 sm:w-auto px-3 sm:px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none';

const firstOfMonth = () => {
  const now = new Date();
  return dateToLocalStr(new Date(now.getFullYear(), now.getMonth(), 1));
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const RefusedBadge: React.FC<{ entry: AuditLogEntry }> = ({ entry }) => {
  const { t } = useTranslation();
  if (entry.statusCode < 400) return null;
  return (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border whitespace-nowrap bg-red-50 text-red-700 border-red-200">
      {t(entry.statusCode >= 500 ? 'auditLog.failed' : 'auditLog.refused')}
    </span>
  );
};

const Target: React.FC<{ entry: AuditLogEntry }> = ({ entry }) => {
  const label = entry.target?.label ?? (entry.action ? null : entry.path);
  if (!label) return null;
  const path = auditTargetPath(entry);
  if (!path) return <span className="font-medium break-words">{label}</span>;
  return (
    <Link to={path} onClick={e => e.stopPropagation()} className="font-medium text-primary underline underline-offset-2 decoration-primary/30 hover:decoration-primary break-words">
      {label}
    </Link>
  );
};

const InlineFacts: React.FC<{ facts: AuditFact[] }> = ({ facts }) => {
  const shown = facts.filter(f => f.main).slice(0, MAX_INLINE_FACTS);
  if (shown.length === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-on-surface-variant">
      {shown.map(f => (
        <span key={f.key} className="min-w-0 max-w-full truncate">
          {f.label} <span className="font-semibold text-on-surface">{f.value}</span>
        </span>
      ))}
    </p>
  );
};

const EntryDetails: React.FC<{ entry: AuditLogEntry; facts: AuditFact[] }> = ({ entry, facts }) => {
  const { t } = useTranslation();
  const hasBody = !!entry.body && Object.keys(entry.body).length > 0;
  return (
    <div className="space-y-4">
      {facts.length > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
          {facts.map(f => (
            <div key={f.key} className="min-w-0">
              <dt className="text-[11px] text-on-surface-variant">{f.label}</dt>
              <dd className="text-sm text-on-surface break-words whitespace-pre-line">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <details className="text-xs text-on-surface-variant">
        <summary className="cursor-pointer py-1 font-semibold">{t('auditLog.technical')}</summary>
        <p className="mt-2 font-mono text-[11px] break-all">{`${entry.method} ${entry.path} · ${entry.statusCode}`}</p>
        {hasBody && <pre className="mt-2 p-4 bg-stone-50 rounded-xl text-[11px] font-mono whitespace-pre-wrap break-all">{JSON.stringify(entry.body, null, 2)}</pre>}
      </details>
    </div>
  );
};

const ExpandButton: React.FC<{ isExpanded: boolean; title: string }> = ({ isExpanded, title }) => {
  const { t } = useTranslation();
  // Le clic remonte à la ligne, qui se déplie ; le bouton sert au clavier et aux lecteurs d'écran.
  return (
    <button type="button" aria-expanded={isExpanded} aria-label={`${t('auditLog.details')} : ${title}`}
      className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg text-on-surface-variant hover:bg-stone-100">
      <ChevronDown className={cn('w-4 h-4 transition-transform', isExpanded && 'rotate-180')} />
    </button>
  );
};

const AuditLogRow: React.FC<{ entry: AuditLogEntry }> = ({ entry }) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);
  const Icon = ICONS[entry.resourceType ?? ''] ?? Settings2;
  const facts = auditFacts(entry, t);
  const refusal = auditRefusal(entry, t);
  const title = auditTitle(entry, t);

  return (
    <li className="border-b border-stone-100 last:border-0">
      <div onClick={() => setIsExpanded(prev => !prev)} className="p-4 sm:px-5 flex items-start gap-3 sm:gap-4 cursor-pointer hover:bg-stone-50/60 transition-colors">
        <span className={cn('w-9 h-9 shrink-0 rounded-xl flex items-center justify-center', refusal ? 'bg-red-50 text-red-700' : 'bg-primary/5 text-primary')}>
          <Icon className="w-4 h-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-on-surface">
            <span className="font-semibold">{title}</span>
            <Target entry={entry} />
            <RefusedBadge entry={entry} />
          </div>
          {refusal && <p className="text-xs text-red-700">{refusal}</p>}
          <InlineFacts facts={facts} />
          <p className="text-xs text-on-surface-variant">
            {auditAuthor(entry, t)}{entry.user && ` (${entry.user.role})`} · <span className="tabular-nums">{timeOf(entry.createdAt)}</span>
          </p>
        </div>
        <ExpandButton isExpanded={isExpanded} title={title} />
      </div>
      {isExpanded && <div className="px-4 sm:px-5 pb-5 sm:pl-[4.5rem]"><EntryDetails entry={entry} facts={facts} /></div>}
    </li>
  );
};

const AuditLogTableRow: React.FC<{ entry: AuditLogEntry }> = ({ entry }) => {
  const { t } = useTranslation();
  const [isExpanded, setIsExpanded] = useState(false);
  const facts = auditFacts(entry, t);
  const refusal = auditRefusal(entry, t);
  const title = auditTitle(entry, t);
  return (
    <>
      <tr onClick={() => setIsExpanded(prev => !prev)} className="cursor-pointer hover:bg-stone-50/60 transition-colors align-top">
        <td className={cn(TD, 'text-xs text-on-surface-variant whitespace-nowrap tabular-nums')}>{formatDateTime(entry.createdAt)}</td>
        <td className={cn(TD, 'text-xs text-on-surface')}>
          {auditAuthor(entry, t)}
          {entry.user && <span className="block text-on-surface-variant">{entry.user.role}</span>}
        </td>
        <td className={cn(TD, 'text-sm font-semibold text-on-surface')}>{title}</td>
        <td className={cn(TD, 'text-sm text-on-surface')}><Target entry={entry} /></td>
        <td className={cn(TD, 'space-y-1 max-w-md')}>
          {refusal && <p className="text-xs text-red-700"><RefusedBadge entry={entry} /> {refusal}</p>}
          <InlineFacts facts={facts} />
        </td>
        <td className="px-2 py-1.5 w-10"><ExpandButton isExpanded={isExpanded} title={title} /></td>
      </tr>
      {isExpanded && <tr><td colSpan={6} className="px-4 pb-5"><EntryDetails entry={entry} facts={facts} /></td></tr>}
    </>
  );
};

const groupByDay = (entries: AuditLogEntry[]) => {
  const days = new Map<string, AuditLogEntry[]>();
  for (const entry of entries) {
    const day = dateToLocalStr(new Date(entry.createdAt));
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days];
};

export const AuditLog: React.FC = () => {
  const { t, i18n } = useTranslation();

  const [resourceType, setResourceType] = useState('');
  const [userId, setUserId] = useState('');
  const [onlyFailed, setOnlyFailed] = useState(false);
  const [dateFrom, setDateFrom] = useState(firstOfMonth());
  const [dateTo,   setDateTo]   = useState(todayLocalStr());
  const [page, setPage] = useState(1);
  const [view, setView] = useStoredView('auditLog.view');

  const { data: resourceTypes } = useAuditLogResourceTypes();
  const { data: authors } = useAuditLogAuthors();
  const { data, isLoading, isError } = useAuditLogs({
    resourceType: resourceType || undefined,
    userId:       userId || undefined,
    failed:       onlyFailed || undefined,
    dateFrom: dateFrom ? startOfDayIso(dateFrom) : undefined,
    dateTo:   dateTo   ? endOfDayIso(dateTo)     : undefined,
    page, limit: 30,
  });

  // Une adresse inconnue appelée au hasard crée aussi une ligne : seuls les domaines réels sont proposés.
  const resourceOptions = useMemo(() => (resourceTypes ?? [])
    .filter(rt => i18n.exists(`auditLog.resources.${rt}`))
    .map(rt => ({ value: rt, label: t(`auditLog.resources.${rt}`) }))
    .sort((a, b) => a.label.localeCompare(b.label)), [resourceTypes, t, i18n]);

  const entries = data?.data ?? [];
  const meta = data?.meta;

  if (isLoading) return <PageLoader />;
  if (isError)   return <PageError />;

  const filter = <T,>(set: (value: T) => void) => (value: T) => { set(value); setPage(1); };
  const today = todayLocalStr();
  const dayLabel = (day: string) => {
    if (day === today) return t('auditLog.today');
    if (day === addDaysToLocalStr(today, -1)) return t('auditLog.yesterday');
    return new Date(`${day}T00:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  };

  return (
    <div className="space-y-8">

      {/* ── Header ── */}
      <div>
        <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('auditLog.title')}</h2>
        <p className="text-[10px] text-on-surface-variant/70 font-bold uppercase tracking-[0.2em] mt-2">
          {t('auditLog.count', { count: meta?.total ?? entries.length })}
        </p>
      </div>

      {/* ── Filters ── */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3 sm:gap-4">
        <div>
          <label htmlFor="audit-author" className={FIELD_LABEL}>{t('auditLog.author')}</label>
          <select id="audit-author" value={userId} onChange={e => filter(setUserId)(e.target.value)} className={FIELD_INPUT}>
            <option value="">{t('auditLog.allAuthors')}</option>
            {(authors ?? []).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="audit-resource" className={FIELD_LABEL}>{t('auditLog.resourceType')}</label>
          <select id="audit-resource" value={resourceType} onChange={e => filter(setResourceType)(e.target.value)} className={FIELD_INPUT}>
            <option value="">{t('common.all')}</option>
            {resourceOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="audit-from" className={FIELD_LABEL}>{t('treasury.from')}</label>
          <input id="audit-from" type="date" value={dateFrom} onChange={e => filter(setDateFrom)(e.target.value)} className={FIELD_INPUT} />
        </div>
        <div>
          <label htmlFor="audit-to" className={FIELD_LABEL}>{t('treasury.to')}</label>
          <input id="audit-to" type="date" value={dateTo} onChange={e => filter(setDateTo)(e.target.value)} className={FIELD_INPUT} />
        </div>
        <button type="button" aria-pressed={onlyFailed} onClick={() => filter(setOnlyFailed)(!onlyFailed)}
          className={cn('flex items-center gap-2 px-3 sm:px-4 py-2.5 rounded-xl border text-sm text-left transition-colors',
            onlyFailed ? 'bg-red-50 border-red-300 text-red-700 font-semibold' : 'bg-white border-stone-200 text-on-surface hover:border-stone-300')}>
          <AlertTriangle className="w-4 h-4" aria-hidden /> {t('auditLog.onlyFailed')}
        </button>
        <ViewToggle value={view} onChange={setView} className="ml-auto" />
      </div>

      {/* ── List ── */}
      {entries.length === 0 ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-16 text-center">
          <ShieldAlert className="w-10 h-10 text-on-surface-variant/20 mx-auto mb-4 stroke-1" />
          <p className="text-sm font-medium text-on-surface-variant">{t('auditLog.empty')}</p>
        </div>
      ) : view === 'table' ? (
        <div className={TABLE_WRAPPER}>
          <table className="w-full text-left min-w-[900px]">
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th className={TH}>{t('common.columns.date')}</th>
                <th className={TH}>{t('auditLog.author')}</th>
                <th className={TH}>{t('auditLog.action')}</th>
                <th className={TH}>{t('auditLog.target')}</th>
                <th className={TH}>{t('auditLog.details')}</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {entries.map(entry => <AuditLogTableRow key={entry.id} entry={entry} />)}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="space-y-6">
          {groupByDay(entries).map(([day, dayEntries]) => (
            <section key={day}>
              <h3 className="text-sm font-semibold text-on-surface mb-2 first-letter:uppercase">{dayLabel(day)}</h3>
              <ul className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                {dayEntries.map(entry => <AuditLogRow key={entry.id} entry={entry} />)}
              </ul>
            </section>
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
          <span className="text-[10px] font-bold text-on-surface-variant/70">
            {t('common.page')} {meta.page} {t('common.of')} {meta.totalPages}
          </span>
          <button
            disabled={!meta.hasNextPage}
            onClick={() => setPage(p => p + 1)}
            className="px-4 py-2 border border-stone-200 rounded-xl text-[10px] font-bold uppercase tracking-widest disabled:opacity-40 hover:border-primary/30 transition-colors"
          >
            {t('common.next')}
          </button>
        </div>
      )}
    </div>
  );
};
