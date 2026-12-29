import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { Task, TaskAction } from '../../api/tasks';
import { useTaskAction } from '../../hooks/useTasks';
import { AutoTextarea } from '../AutoTextarea';
import { Modal } from '../Modal';
import { ConfirmModal } from '../ConfirmModal';
import { ErrorNote, taskErrorMessage } from './TaskBits';

const BUTTON = 'min-h-11 px-4 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50';
const PRIMARY = 'bg-primary text-white hover:bg-primary-container';
const SECONDARY = 'bg-stone-100 text-on-surface-variant hover:bg-stone-200';
const FIELD = 'w-full px-4 py-3 bg-stone-50 border border-stone-200 rounded-xl text-base sm:text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none';

type Runnable = Exclude<TaskAction, 'edit'>;

export const CARD_ACTIONS: Runnable[] = ['start', 'complete', 'reopen'];
export const TEAM_CARD_ACTIONS: Runnable[] = ['claim', 'complete'];
export const DETAIL_ACTIONS: Runnable[] = ['claim', 'start', 'complete', 'release', 'reopen', 'cancel'];

// Boutons d'une tâche, d'après les actions permises renvoyées par le serveur. `show` restreint
// ceux d'une carte ; la fiche les affiche tous. `onError` remonte l'erreur à la liste : après un
// 409, la carte peut avoir disparu avec son message.
export const TaskActions: React.FC<{ task: Task; show: Runnable[]; onError?: (message: string) => void }> = ({ task, show, onError }) => {
  const { t } = useTranslation();
  const run = useTaskAction();
  const [dialog, setDialog] = useState<'complete' | 'cancel' | null>(null);
  const [text, setText] = useState('');
  const [ownError, setOwnError] = useState('');
  const setError = onError ?? setOwnError;

  const visible = show.filter(action => task.actions.includes(action));
  // Un seul bouton mis en avant : prendre la tâche si elle est libre, sinon la terminer.
  const primary: Runnable = visible.includes('claim') ? 'claim' : 'complete';

  const perform = (action: Runnable, body?: { comment?: string; reason?: string }) => {
    setError('');
    run.mutate({ id: task.id, action, body }, {
      onSuccess: () => setDialog(null),
      onError:   err => { setDialog(null); setError(taskErrorMessage(err, t)); },
    });
  };

  const handleClick = (action: Runnable) => {
    if (action !== 'complete' && action !== 'cancel') { perform(action); return; }
    setText('');
    setError('');
    setDialog(action);
  };

  const confirmCancel = () => perform('cancel', { reason: text.trim() });

  if (!visible.length && !dialog && !ownError) return null;

  return (
    <div className="space-y-3">
      <ErrorNote message={ownError} />
      {visible.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {visible.map(action => (
            <button key={action} type="button" onClick={() => handleClick(action)} disabled={run.isPending}
              className={cn(BUTTON, action === primary ? PRIMARY : SECONDARY)}>
              {t(`tasks.action.${action}`)}
            </button>
          ))}
        </div>
      )}

      <Modal isOpen={dialog === 'complete'} onClose={() => setDialog(null)} title={t('tasks.completeTitle', { title: task.title })}
        className="max-w-sm bg-white rounded-3xl shadow-2xl border border-stone-100 p-5 sm:p-8">
        <div className="flex items-start justify-between gap-4 mb-5">
          <h3 className="font-display italic text-2xl text-on-surface min-w-0 break-words">{t('tasks.completeTitle', { title: task.title })}</h3>
          {/* Premier élément focalisé : le clavier du téléphone ne s'ouvre pas sur le commentaire. */}
          <button type="button" onClick={() => setDialog(null)} aria-label={t('common.close')} className="p-2 -mr-2 rounded-full text-on-surface-variant/50 hover:bg-stone-100">
            <X className="w-5 h-5" />
          </button>
        </div>
        <label className="block text-xs text-on-surface-variant/70 mb-5">
          {t('tasks.commentOptional')}
          <AutoTextarea rows={2} maxLength={1000} value={text} onChange={e => setText(e.target.value)} className={cn(FIELD, 'mt-1.5')} />
        </label>
        <button type="button" disabled={run.isPending} onClick={() => perform('complete', { comment: text.trim() })} className={cn(BUTTON, PRIMARY, 'w-full min-h-12')}>
          {run.isPending ? t('common.saving') : t('tasks.action.complete')}
        </button>
      </Modal>

      <ConfirmModal isOpen={dialog === 'cancel'} onClose={() => setDialog(null)}
        onConfirm={confirmCancel}
        title={t('tasks.cancelTitle')} message={t('tasks.cancelMessage')} confirmLabel={t('tasks.action.cancel')} cancelLabel={t('common.back')}
        isPending={run.isPending} confirmDisabled={!text.trim()}>
        <label className="block text-xs text-on-surface-variant/70">
          {t('tasks.cancelReason')}
          <input type="text" maxLength={300} value={text} onChange={e => setText(e.target.value)} className={cn(FIELD, 'mt-1.5')} />
        </label>
      </ConfirmModal>
    </div>
  );
};
