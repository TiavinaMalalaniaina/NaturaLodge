import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { CHECKED_OUT_STATUSES } from '../lib/bookingStatus';
import { businessDateOf, businessDayBounds, fromDbDate, toDbDate } from '../lib/businessDay';
import { roleHasPermission } from '../lib/permissions';
import { cashAccountVisibilityFilter } from '../lib/treasuryAccess';
import { computeEffectiveStatus, computePaymentStatus } from './booking.service';
import * as expenseService from './expense.service';

const addDays = (day: string, n: number) => fromDbDate(new Date(toDbDate(day).getTime() + n * 86_400_000));
const earliest = (a: string, b: string) => a < b ? a : b;

// Du lundi au dimanche.
function weekOf(day: string): string[] {
  const monday = addDays(day, -((toDbDate(day).getUTCDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const bookingInclude = {
  guest:    { select: { id: true, name: true } },
  rooms:    { select: { roomId: true, arrival: true, departure: true, room: { select: { number: true } } } },
  invoices: { where: { kind: 'STANDARD' as const }, select: { status: true }, orderBy: { issuedAt: 'desc' as const }, take: 1 },
};
type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

// Séjour réel, en journées ('AAAA-MM-JJ') : un départ anticipé libère la chambre ce jour-là, un
// client pas encore parti après la date prévue l'occupe jusqu'à aujourd'hui.
function stayOf(b: BookingRow, today: string) {
  const start = fromDbDate(b.arrival);
  const planned = fromDbDate(b.departure);
  let end = planned;
  if (CHECKED_OUT_STATUSES.includes(b.status) && b.checkedOutAt) end = earliest(planned, businessDateOf(b.checkedOutAt));
  else if (b.status === 'CHECKED_IN' && planned < today) end = today;
  if (end < start) end = start;

  const rooms = b.rooms.map(r => {
    const until = fromDbDate(r.departure);
    return { roomId: r.roomId, number: r.room.number, start: fromDbDate(r.arrival), end: until === planned ? end : earliest(until, end) };
  });
  return { booking: b, start, end, rooms };
}
type Stay = ReturnType<typeof stayOf>;

// Client attendu un jour passé et toujours pas arrivé : à traiter aujourd'hui, avec les arrivées.
const isLateArrival = (s: Stay, day: string, today: string) =>
  day === today && s.start < day && s.end > day && (s.booking.status === 'CONFIRMED' || s.booking.status === 'AWAITING');

const isArrival   = (s: Stay, day: string, today: string) => s.start === day || isLateArrival(s, day, today);
const isDeparture = (s: Stay, day: string) => s.end === day;
const isStaying   = (s: Stay, day: string, today: string) => s.start < day && s.end > day && !isLateArrival(s, day, today);

function takenRooms(stays: Stay[], day: string): number {
  return new Set(stays.flatMap(s => s.rooms.filter(r => r.start <= day && r.end > day).map(r => r.roomId))).size;
}

async function reservations(day: string, today: string) {
  const week = weekOf(day);
  const [rows, totalRooms] = await Promise.all([
    prisma.booking.findMany({
      where: {
        status: { not: 'CANCELLED' },
        arrival: { lt: toDbDate(addDays(week[6], 1)) },
        OR: [{ departure: { gte: toDbDate(week[0]) } }, { status: 'CHECKED_IN' }],
      },
      include: bookingInclude,
      orderBy: [{ arrival: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.room.count(),
  ]);
  const stays = rows.map(b => stayOf(b, today));

  const present = (s: Stay, concerns: (r: Stay['rooms'][number]) => boolean) => {
    const rooms = s.rooms.filter(concerns);
    const { booking: b } = s;
    return {
      id: b.id, guest: b.guest,
      rooms:     (rooms.length ? rooms : s.rooms).map(r => r.number),
      arrival:   fromDbDate(b.arrival),
      departure: fromDbDate(b.departure),
      effectiveStatus: computeEffectiveStatus(b),
      paymentStatus:   computePaymentStatus(b),
    };
  };

  return {
    totalRooms,
    takenRooms: takenRooms(stays, day),
    arrivals:   stays.filter(s => isArrival(s, day, today)).map(s => present(s, r => r.start === day)),
    departures: stays.filter(s => isDeparture(s, day)).map(s => present(s, r => r.end === day)),
    staying:    stays.filter(s => isStaying(s, day, today)).map(s => present(s, r => r.start <= day && r.end > day)),
    week: week.map(d => ({
      date:       d,
      takenRooms: takenRooms(stays, d),
      arrivals:   stays.filter(s => isArrival(s, d, today)).length,
      departures: stays.filter(s => isDeparture(s, d)).length,
    })),
  };
}

// Même périmètre que l'écran Trésorerie : comptes actifs visibles pour le rôle. Les virements sont
// à part, sinon déplacer de l'argent d'une caisse à l'autre gonflerait les entrées et les sorties.
async function treasury(day: string, today: string, roleName: string) {
  if (day > today) return { isFuture: true, accounts: [] };

  const visible = await cashAccountVisibilityFilter(roleName);
  const accounts = (await prisma.ledgerAccount.findMany({
    where:   { isCashAccount: true, isActive: true },
    orderBy: { code: 'asc' },
    select:  { id: true, code: true, name: true },
  })).filter(a => visible(a.id));
  const accountId = { in: accounts.map(a => a.id) };

  const { start, end } = businessDayBounds(day);
  const [before, lines] = await Promise.all([
    prisma.journalLine.groupBy({ by: ['accountId'], where: { accountId, entry: { date: { lt: start } } }, _sum: { debit: true, credit: true } }),
    prisma.journalLine.findMany({
      where:  { accountId, entry: { date: { gte: start, lt: end } } },
      select: { accountId: true, debit: true, credit: true, entry: { select: { source: true } } },
    }),
  ]);
  const openingById = new Map(before.map(b => [b.accountId, (b._sum.debit ?? 0) - (b._sum.credit ?? 0)]));

  return {
    isFuture: false,
    accounts: accounts.map(account => {
      const opening = openingById.get(account.id) ?? 0;
      let totalIn = 0, totalOut = 0, transfers = 0;
      for (const l of lines) {
        if (l.accountId !== account.id) continue;
        if (l.entry.source === 'TRANSFER') transfers += l.debit - l.credit;
        else { totalIn += l.debit; totalOut += l.credit; }
      }
      return { ...account, opening, totalIn, totalOut, transfers, closing: opening + totalIn - totalOut + transfers };
    }),
  };
}

/** Une partie vaut null quand le rôle n'a pas la permission de l'écran correspondant. */
export async function get(date: string | undefined, roleName: string, userId: string) {
  const today = businessDateOf(new Date());
  const day = date ?? today;
  const [canBookings, canTreasury, canExpenses] = await Promise.all([
    roleHasPermission(roleName, 'bookings.view'),
    roleHasPermission(roleName, 'ledger.view_cash_accounts'),
    roleHasPermission(roleName, 'expenses.view'),
  ]);

  return {
    date: day, today,
    reservations: canBookings ? await reservations(day, today) : null,
    treasury:     canTreasury ? await treasury(day, today, roleName) : null,
    expenses:     canExpenses ? await expenseService.listOfDay(day, roleName, userId) : null,
  };
}
