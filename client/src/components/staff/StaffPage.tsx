import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';

export const StaffPage: React.FC<{ title: string; backTo?: string; children: React.ReactNode }> = ({ title, backTo, children }) => {
  const { t } = useTranslation();
  return (
    <div className="max-w-2xl space-y-4 pb-12">
      <div className="flex items-center gap-2">
        {backTo && (
          <Link to={backTo} aria-label={t('common.back')} className="flex items-center justify-center w-11 h-11 -ml-3 shrink-0 rounded-full text-on-surface-variant/70 hover:bg-stone-100">
            <ArrowLeft className="w-5 h-5" />
          </Link>
        )}
        <h2 className="font-display italic text-3xl text-primary leading-tight min-w-0 break-words">{title}</h2>
      </div>
      {children}
    </div>
  );
};
