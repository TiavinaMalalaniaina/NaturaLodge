import React, { useState } from 'react';
import { List, Table2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';

export type ViewMode = 'list' | 'table';

const VIEW_OPTIONS = [{ view: 'list', Icon: List }, { view: 'table', Icon: Table2 }] as const;

// Choix d'affichage mémorisé par écran dans le navigateur (`storageKey` propre à chaque liste).
export function useStoredView(storageKey: string, fallback: ViewMode = 'list') {
  const [view, setView] = useState<ViewMode>(() => {
    const stored = localStorage.getItem(storageKey);
    return stored === 'list' || stored === 'table' ? stored : fallback;
  });
  const change = (next: ViewMode) => { setView(next); localStorage.setItem(storageKey, next); };
  return [view, change] as const;
}

export const ViewToggle: React.FC<{ value: ViewMode; onChange: (view: ViewMode) => void; className?: string }> = ({ value, onChange, className }) => {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t('common.viewMode.label')} className={cn('flex p-1 bg-white border border-stone-200 rounded-xl shrink-0', className)}>
      {VIEW_OPTIONS.map(({ view, Icon }) => (
        <button key={view} type="button" onClick={() => onChange(view)} aria-pressed={value === view}
          className={cn('flex items-center gap-2 px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest transition-colors',
            value === view ? 'bg-primary text-white' : 'text-on-surface-variant/60 hover:text-on-surface')}>
          <Icon className="w-4 h-4" /> <span className="hidden sm:inline">{t(`common.viewMode.${view}`)}</span>
        </button>
      ))}
    </div>
  );
};

// Styles communs des tableaux de liste.
export const TABLE_WRAPPER = 'bg-white rounded-2xl border border-stone-200 overflow-x-auto';
export const TABLE_HEAD_ROW = 'bg-stone-50/50 border-b border-stone-100';
export const TH = 'px-4 py-3 text-[10px] font-bold tracking-widest uppercase text-on-surface-variant/60 whitespace-nowrap';
export const TD = 'px-4 py-3';
