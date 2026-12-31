import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/utils';
import { CleaningRoom } from '../api/rooms';
import { useAuth } from '../context/AuthContext';
import { useCleaningRooms, useSetRoomCleaning } from '../hooks/useRooms';
import { PageError, PageLoader } from '../components/QueryLoader';
import { ErrorNote, UrgentBadge, taskErrorMessage } from '../components/tasks/TaskBits';

// Le plus pressé d'abord : un client arrive aujourd'hui, puis les ménages urgents.
const rank = (room: CleaningRoom) => (room.arrivalToday ? 0 : room.task?.urgent ? 1 : 2);

const RoomRow: React.FC<{ room: CleaningRoom; onError: (message: string) => void }> = ({ room, onError }) => {
  const { t } = useTranslation();
  const { can } = useAuth();
  const setCleaning = useSetRoomCleaning();
  const dirty = !!room.task;
  const facts = [
    room.arrivalToday && t('housekeeping.arrivalToday'),
    room.departureToday && t('housekeeping.departureToday'),
    // Le planificateur passe la chambre en OCCUPIED dès le matin de l'arrivée, avant le client.
    room.status === 'occupied' && !room.arrivalToday && t('housekeeping.occupied'),
    room.status === 'maintenance' && t('status.maintenance'),
    room.task?.status === 'in_progress' && t('housekeeping.inProgress'),
    dirty && (room.task?.assignee ?? t('tasks.unassigned')),
  ].filter(Boolean).join(' · ');

  return (
    <li className={cn('bg-white rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3', dirty && room.arrivalToday ? 'border-amber-300' : 'border-stone-200')}>
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-display italic text-2xl text-primary leading-none">{room.number}</span>
          <span className="text-xs text-on-surface-variant/70">{room.type}</span>
          {room.task?.urgent && <UrgentBadge />}
        </p>
        {facts && <p className="mt-1 text-xs text-on-surface-variant">{facts}</p>}
        {room.task && can('tasks.view_all') && (
          <Link to={`/tasks/${room.task.id}`} className="inline-flex items-center min-h-8 text-xs font-bold text-primary hover:underline">{t('housekeeping.seeTask')}</Link>
        )}
      </div>
      {can('rooms.update_cleaning') && (
        <button type="button" disabled={setCleaning.isPending} aria-label={`${t(dirty ? 'housekeeping.markClean' : 'housekeeping.request')} — ${room.number}`}
          onClick={() => { onError(''); setCleaning.mutate({ id: room.id, clean: dirty }, { onError: err => onError(taskErrorMessage(err, t)) }); }}
          className={cn('min-h-11 px-4 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-colors disabled:opacity-50',
            dirty ? 'bg-primary text-white hover:bg-primary-container' : 'bg-stone-100 text-on-surface-variant hover:bg-stone-200')}>
          {t(dirty ? 'housekeeping.markClean' : 'housekeeping.request')}
        </button>
      )}
    </li>
  );
};

export const Housekeeping: React.FC = () => {
  const { t } = useTranslation();
  const { data: rooms, isLoading } = useCleaningRooms();
  const [error, setError] = useState('');
  if (isLoading) return <PageLoader />;
  if (!rooms) return <PageError />;

  const sections = [
    { key: 'toClean',    empty: 'none',         rooms: rooms.filter(r => r.task).sort((a, b) => rank(a) - rank(b)) },
    { key: 'cleanRooms', empty: 'noCleanRooms', rooms: rooms.filter(r => !r.task) },
  ];

  return (
    <div className="space-y-8 pb-12 max-w-3xl">
      <div>
        <h2 className="font-display italic text-3xl md:text-4xl text-primary leading-none">{t('housekeeping.title')}</h2>
        <p className="mt-2 text-sm text-on-surface-variant/70">{t('housekeeping.hint')}</p>
      </div>
      <ErrorNote message={error} />
      {sections.map(section => (
        <section key={section.key} className="space-y-3">
          <h3 className="text-sm font-bold text-on-surface">{t(`housekeeping.${section.key}`)} ({section.rooms.length})</h3>
          {section.rooms.length === 0
            ? <p className="bg-white rounded-2xl border border-stone-200 p-6 text-sm text-on-surface-variant/70">{t(`housekeeping.${section.empty}`)}</p>
            : <ul className="space-y-3">{section.rooms.map(room => <RoomRow key={room.id} room={room} onError={setError} />)}</ul>}
        </section>
      ))}
    </div>
  );
};
