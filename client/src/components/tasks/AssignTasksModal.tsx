import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TaskAssignment } from '../../api/tasks';
import { Modal } from '../Modal';
import { SearchSelect } from '../SearchSelect';
import { parseAssignment, useAssigneeOptions } from './assignment';

const NOBODY = 'none';

interface Props {
  isOpen:        boolean;
  onClose:       () => void;
  count:         number;
  hasInProgress: boolean;
  isPending:     boolean;
  onAssign:      (assignment: TaskAssignment | null) => void;
}

export const AssignTasksModal: React.FC<Props> = ({ isOpen, onClose, count, hasInProgress, isPending, onAssign }) => {
  const { t } = useTranslation();
  const options = useAssigneeOptions(isOpen);
  const [value, setValue] = useState('');
  useEffect(() => { if (isOpen) setValue(''); }, [isOpen]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (value && !isPending) onAssign(value === NOBODY ? null : parseAssignment(value));
  };

  const heading = t('tasks.assignTitle', { count });
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={heading} className="max-w-sm bg-white rounded-3xl shadow-2xl border border-stone-100 p-5 sm:p-8">
      <div className="flex justify-between items-start gap-4 mb-6">
        <h3 className="font-display italic text-2xl text-primary">{heading}</h3>
        <button type="button" onClick={onClose} aria-label={t('common.close')} className="p-2 -mr-2 rounded-full hover:bg-stone-50">
          <X className="w-5 h-5 text-on-surface-variant" />
        </button>
      </div>
      {/* Hauteur réservée à la liste déroulante, qui serait coupée par le bas de la fenêtre. */}
      <form onSubmit={submit} className="flex flex-col min-h-88 gap-4">
        <SearchSelect options={[...options, { value: NOBODY, label: t('tasks.form.clearAssignee'), group: t('tasks.unassigned') }]} value={value} onChange={setValue}
          aria-label={t('tasks.form.assignee')} placeholder={t('tasks.form.assigneePlaceholder')} emptyText={t('tasks.form.assigneeEmpty')} />
        {hasInProgress && <p className="text-xs text-amber-700">{t('tasks.form.reassignHint')}</p>}
        <button type="submit" disabled={!value || isPending}
          className="mt-auto w-full min-h-12 bg-zinc-900 text-white rounded-xl font-bold text-[11px] tracking-[0.2em] uppercase hover:bg-black transition-colors disabled:opacity-50">
          {isPending ? t('common.saving') : t('tasks.assign')}
        </button>
      </form>
    </Modal>
  );
};
