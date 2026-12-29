import React, { useMemo, useState } from 'react';
import { ChevronRight, Search, UserPlus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { STAFF_ROLE_CLASS } from '../lib/statusColors';
import { useStaff } from '../hooks/useStaff';
import { useAuth } from '../context/AuthContext';
import { FilterChip } from '../components/FilterChip';
import { PageError, PageLoader } from '../components/QueryLoader';
import { StaffAvatar, StaffStatus } from '../components/staff/StaffBits';

const ALL = 'ALL';
const CHIP_ACTIVE = 'bg-zinc-900 text-white border-zinc-900';

export const Staff: React.FC = () => {
  const { data: staffList = [], isLoading, isError } = useStaff();
  const { t } = useTranslation();
  const { can } = useAuth();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState(ALL);
  const [showInactive, setShowInactive] = useState(false);

  const inactive = staffList.filter(m => m.status === 'inactive');
  const current = staffList.filter(m => m.status !== 'inactive');
  const onLeaveCount = current.filter(m => m.status === 'on-leave').length;

  const base = showInactive ? inactive : current;
  const roles = useMemo(() => [...new Set(staffList.map(m => m.role))].sort(), [staffList]);
  const q = search.trim().toLowerCase();
  // Une recherche porte sur tout le monde : un ancien employé doit rester trouvable.
  const shown = (q ? staffList : base).filter(m =>
    (roleFilter === ALL || m.role === roleFilter) &&
    (!q || [m.name, m.username, m.email, m.role].some(v => v.toLowerCase().includes(q))));

  if (isLoading) return <PageLoader />;
  if (isError) return <PageError />;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap justify-between items-end gap-4">
        <div>
          <h2 className="font-display italic text-3xl md:text-4xl text-on-surface leading-none">{t('staff.title')}</h2>
          <p className="mt-2 text-sm text-on-surface-variant/70">{t('staff.summary', { active: current.length - onLeaveCount, onLeave: onLeaveCount })}</p>
        </div>
        {can('staff.create') && (
          <Link to="/staff/new" className="w-full sm:w-auto min-h-12 px-6 bg-zinc-900 text-white rounded-xl text-xs font-bold tracking-widest uppercase hover:bg-black transition-colors flex items-center justify-center gap-2">
            <UserPlus className="w-4 h-4" /> {t('staff.grantAccess')}
          </Link>
        )}
      </div>

      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-on-surface-variant/40" />
          <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('staff.searchPlaceholder')} aria-label={t('staff.searchPlaceholder')}
            className="w-full h-12 pl-12 pr-4 bg-white border border-stone-200 rounded-xl focus:ring-2 focus:ring-primary/10 focus:border-primary outline-none text-base sm:text-sm" />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {[ALL, ...roles].map(r => (
            <FilterChip key={r} active={roleFilter === r} onClick={() => setRoleFilter(r)} activeClassName={CHIP_ACTIVE}>{r === ALL ? t('staff.all') : r}</FilterChip>
          ))}
          {inactive.length > 0 && (
            <FilterChip active={showInactive} onClick={() => setShowInactive(v => !v)} activeClassName={CHIP_ACTIVE}>{t('staff.showInactive', { count: inactive.length })}</FilterChip>
          )}
        </div>
      </div>

      {shown.length === 0 ? (
        <p className="py-12 text-center text-sm text-on-surface-variant/70">{t('staff.empty')}</p>
      ) : (
        <ul className="bg-white rounded-3xl border border-stone-200 divide-y divide-stone-100 overflow-hidden">
          {shown.map(member => (
            <li key={member.id}>
              <Link to={`/staff/${member.id}`} className={cn('flex items-center gap-3 sm:gap-4 px-4 sm:px-6 py-4 hover:bg-stone-50 transition-colors', member.status === 'inactive' && 'opacity-60')}>
                <StaffAvatar member={member} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-on-surface truncate">{member.name}</p>
                  <p className="text-xs text-on-surface-variant/70 truncate">{`@${member.username}`}</p>
                </div>
                <div className="hidden md:block w-44 text-xs text-on-surface-variant/70">
                  {member.lastSeen ? t('staff.lastSeen', { when: member.lastSeen }) : t('staff.neverLoggedIn')}
                </div>
                <div className="flex flex-col sm:flex-row items-end sm:items-center sm:justify-between gap-1.5 sm:gap-4 sm:w-56">
                  <span className={cn('text-[9px] font-bold uppercase tracking-widest px-2.5 py-1 rounded-full border', STAFF_ROLE_CLASS[member.role] ?? 'bg-stone-50 text-stone-600 border-stone-200')}>{member.role}</span>
                  <StaffStatus status={member.status} />
                </div>
                <ChevronRight className="hidden sm:block w-4 h-4 text-on-surface-variant/40" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};
