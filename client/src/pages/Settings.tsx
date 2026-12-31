import React from 'react';
import { Globe, Receipt, Check, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useAuth } from '../context/AuthContext';
import { useTaskAssignees } from '../hooks/useTasks';
import { SearchSelect } from '../components/SearchSelect';
import { useSettings, useUpdateSettings } from '../hooks/useSettings';
import { getApiErrorMessage } from '../lib/apiError';

const CleaningTeam: React.FC<{ roleId: string | null }> = ({ roleId }) => {
  const { t } = useTranslation();
  const { data } = useTaskAssignees(true);
  const update = useUpdateSettings();
  return (
    <section className="bg-white rounded-[2.5rem] border border-stone-200/60 organic-shadow p-8 md:p-12 space-y-4 max-w-3xl">
      <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-on-surface-variant flex items-center gap-2">
        <Sparkles className="w-4 h-4 text-primary" /> {t('nav.housekeeping')}
      </h3>
      <label htmlFor="cleaning-role" className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 block">{t('settings.cleaningRole')}</label>
      <SearchSelect id="cleaning-role" options={(data?.roles ?? []).map(r => ({ value: r.id, label: r.name }))} value={roleId ?? ''}
        onChange={value => update.mutate({ cleaningRoleId: value || null })} disabled={update.isPending}
        placeholder={t('tasks.unassigned')} emptyText={t('tasks.form.assigneeEmpty')} clearLabel={t('tasks.form.clearAssignee')} className="max-w-sm" />
      <p className="text-xs text-on-surface-variant/60 font-light">{t('settings.cleaningRoleHint')}</p>
      {update.isSuccess && <p role="status" className="flex items-center gap-1 text-xs text-emerald-700"><Check className="w-3.5 h-3.5" /> {t('settings.saved')}</p>}
      {update.isError && <p role="alert" className="text-xs text-red-600">{getApiErrorMessage(update.error, t('common.error'))}</p>}
    </section>
  );
};

export const Settings: React.FC = () => {
  const { t } = useTranslation();
  const { can } = useAuth();
  const { data: settings } = useSettings();
  const updateSettings = useUpdateSettings();
  const [taxRate, setTaxRate] = React.useState<string | null>(null);
  const [error, setError] = React.useState('');

  const canManage = can('settings.manage');
  const value = taxRate ?? (settings ? String(settings.defaultTaxRate) : '');
  const parsed = Number(value);
  const valid = value !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 100;
  const dirty = taxRate !== null && settings !== undefined && parsed !== settings.defaultTaxRate;

  const handleSave = () => {
    setError('');
    updateSettings.mutate({ defaultTaxRate: parsed }, {
      onSuccess: () => setTaxRate(null),
      onError: (err) => setError(getApiErrorMessage(err, t('common.error'))),
    });
  };

  return (
    <div className="space-y-10 pb-20">
      <div>
        <h2 className="font-display italic text-3xl md:text-4xl text-on-surface mb-1 leading-none">{t('settings.title')}</h2>
        <p className="text-[10px] font-sans font-bold uppercase tracking-[0.3em] text-on-surface-variant/40">{t('settings.configure')}</p>
      </div>

      <section className="bg-white rounded-[2.5rem] border border-stone-200/60 organic-shadow p-8 md:p-12 space-y-8 max-w-3xl">
        <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-on-surface-variant flex items-center gap-2">
          <Globe className="w-4 h-4 text-primary" /> {t('settings.language')}
        </h3>
        <div className="flex items-center gap-6">
          <p className="text-sm text-on-surface-variant font-light">{t('settings.language')}</p>
          <LanguageSwitcher />
        </div>
      </section>

      <section className="bg-white rounded-[2.5rem] border border-stone-200/60 organic-shadow p-8 md:p-12 space-y-6 max-w-3xl">
        <h3 className="text-xs font-bold uppercase tracking-[0.2em] text-on-surface-variant flex items-center gap-2">
          <Receipt className="w-4 h-4 text-primary" /> {t('settings.billing')}
        </h3>
        <div className="space-y-2">
          <label htmlFor="default-tax-rate" className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant/50 block">
            {t('settings.defaultTaxRate')}
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <input
              id="default-tax-rate"
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={value}
              disabled={!canManage || !settings}
              onChange={e => setTaxRate(e.target.value)}
              className="w-32 px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-sm font-mono focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none disabled:opacity-60"
            />
            {canManage && (
              <button
                onClick={handleSave}
                disabled={!dirty || !valid || updateSettings.isPending}
                className="px-5 py-3 bg-primary text-white rounded-xl text-[10px] font-bold uppercase tracking-widest hover:bg-primary/90 transition-colors disabled:opacity-40"
              >
                {updateSettings.isPending ? t('common.saving') : t('common.save')}
              </button>
            )}
            {updateSettings.isSuccess && !dirty && (
              <span className="flex items-center gap-1 text-xs text-emerald-700">
                <Check className="w-3.5 h-3.5" /> {t('settings.saved')}
              </span>
            )}
          </div>
          <p className="text-xs text-on-surface-variant/60 font-light">{t('settings.defaultTaxRateHint')}</p>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
      </section>

      {canManage && can('tasks.manage') && settings && <CleaningTeam roleId={settings.cleaningRoleId} />}
    </div>
  );
};
