import { prisma } from './prisma';
import { TERMINAL_STATUSES } from './bookingStatus';
import { expireRequests } from '../services/websiteRequest.service';
import { processOutbox } from '../services/websiteEmail.service';
import { purgeOldEvents } from '../services/websiteEvent.service';
import { processPendingPushes } from '../services/staffPush.service';
import { generateDueTasks } from '../services/taskTemplate.service';
import { purgeExpiredProofs } from '../services/websiteProof.service';

async function markArrivalsOccupied(): Promise<void> {
  const now   = new Date();
  const start = new Date(now); start.setHours(0, 0, 0, 0);
  const end   = new Date(now); end.setHours(23, 59, 59, 999);

  const arrivingToday = await prisma.bookingRoom.findMany({
    where: {
      arrival: { gte: start, lte: end },
      booking: { status: { notIn: TERMINAL_STATUSES } },
      room:    { status: { not: 'MAINTENANCE' } },
    },
    select: { roomId: true },
  });

  const roomIds = [...new Set(arrivingToday.map(br => br.roomId))];
  if (roomIds.length === 0) return;

  await prisma.room.updateMany({
    where: { id: { in: roomIds } },
    data:  { status: 'OCCUPIED' },
  });

  console.log(`[Scheduler] ${roomIds.length} chambre(s) passée(s) à OCCUPIED pour les arrivées du jour`);
}

function msUntilMidnight(): number {
  const now      = new Date();
  const midnight = new Date(now);
  midnight.setDate(midnight.getDate() + 1);
  midnight.setHours(0, 1, 0, 0); // 00:01 pour être sûr
  return midnight.getTime() - now.getTime();
}

export function startScheduler(): void {
  let expiring = false;
  const expire = async () => {
    if (expiring) return;
    expiring = true;
    try { await generateDueTasks(); } catch (error) { console.error('[Recurring tasks]', error); }
    try { await expireRequests(); } catch (error) { console.error('[Website requests]', error); }
    try { await processOutbox(); } catch (error) { console.error('[Website emails]', error); }
    try { await purgeOldEvents(); } catch (error) { console.error('[Website events]', error); }
    try { await purgeExpiredProofs(); } catch (error) { console.error('[Payment proofs]', error); }
    try { await processPendingPushes(); } catch (error) { console.error('[Staff push]', error); }
    finally { expiring = false; }
  };
  void expire();
  setInterval(() => { void expire(); }, 60000).unref();
  // Exécution immédiate au démarrage du serveur (rattraper les arrivées du jour si redémarrage)
  markArrivalsOccupied().catch(console.error);

  function scheduleNext() {
    setTimeout(() => {
      markArrivalsOccupied().catch(console.error);
      scheduleNext();
    }, msUntilMidnight());
  }
  scheduleNext();

  console.log('[Scheduler] Démarré — arrivées du jour traitées à 00:01 chaque nuit');
}
