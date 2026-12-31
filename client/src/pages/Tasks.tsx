import React from 'react';
import { Plus, Repeat } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { useAuth } from '../context/AuthContext';
import { AllTasks } from '../components/tasks/AllTasks';
import { MyTasks } from '../components/tasks/MyTasks';

const TABS = ['all', 'mine'] as const;

export const Tasks: React.FC = () => {
  const { t } = useTranslation();
  const { can } = useAuth();
  const [params, setParams] = useSearchParams();

  const canViewAll = can('tasks.view_all');
  const tab = canViewAll && params.get('tab') !== 'mine' ? 'all' : 'mine';

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-wrap justify-between items-end gap-4">
        <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{canViewAll ? t('tasks.title') : t('tasks.mine')}</h2>
        <div className="flex flex-wrap gap-2">
        {can('tasks.manage_templates') && (
          <Link to="/tasks/recurring"
            className="flex items-center gap-2 px-5 min-h-11 bg-white border border-stone-200 text-on-surface rounded-xl text-[10px] font-bold uppercase tracking-widest hover:border-primary/30 transition-colors">
            <Repeat className="w-4 h-4" /> {t('taskTemplates.title')}
          </Link>
        )}
        {can('tasks.manage') && (
          <Link to="/tasks/new"
            className="flex items-center gap-2 px-5 min-h-11 bg-zinc-900 text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-black transition-colors">
            <Plus className="w-4 h-4" /> {t('tasks.new')}
          </Link>
        )}
        </div>
      </div>

      {canViewAll && (
        <div role="group" aria-label={t('tasks.title')} className="grid grid-cols-2 gap-1 p-1 bg-stone-200/70 rounded-xl sm:max-w-sm">
          {TABS.map(key => (
            <button key={key} type="button" onClick={() => setParams(key === 'mine' ? { tab: 'mine' } : {}, { replace: true })} aria-pressed={tab === key}
              className={cn('min-h-11 px-4 rounded-lg text-sm font-bold transition-colors', tab === key ? 'bg-primary text-white shadow-sm' : 'text-on-surface-variant hover:bg-white/60')}>
              {t(`tasks.${key}`)}
            </button>
          ))}
        </div>
      )}

      {tab === 'all' ? <AllTasks /> : <MyTasks />}
    </div>
  );
};
