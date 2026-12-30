import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { invalidatePermissionCache } from '../../src/lib/permissions';
import { invalidateTreasuryAccessCache } from '../../src/lib/treasuryAccess';
import { businessDayBounds, toDbDate } from '../../src/lib/businessDay';
import * as ledgerService from '../../src/services/ledger.service';
import { prisma, resetDb } from '../helpers/db';
import { addDaysTo, today } from '../helpers/dates';
import { createStaff, insertBooking } from '../helpers/factories';
import { accountId } from '../helpers/ledger';

type Auth = { Authorization: string };
const MAIN = '530000';
const SMALL = '531100';

const overview = async (auth: Auth, date?: string) =>
  (await request(app).get('/api/daily-overview').query(date ? { date } : {}).set(auth).expect(200)).body;
const names = (rows: { guest: { name: string } }[]) => rows.map(r => r.guest.name).sort();
const at = (offset: number) => toDbDate(addDaysTo(today(), offset));
const noonOf = (date: string) => new Date(businessDayBounds(date).start.getTime() + 12 * 3_600_000);

describe('État du jour', () => {
  beforeEach(resetDb);

  it('répartit les séjours entre arrivées, départs et clients présents', async () => {
    const { auth } = await createStaff('GERANT');
    await insertBooking('CONFIRMED',  { arrival: at(0),  departure: at(2), guestName: 'Arrive' });
    await insertBooking('CHECKED_IN', { arrival: at(-2), departure: at(0), guestName: 'Part' });
    await insertBooking('CHECKED_IN', { arrival: at(-1), departure: at(1), guestName: 'Reste' });
    await insertBooking('CANCELLED',  { arrival: at(0),  departure: at(2), guestName: 'Annulé' });
    await insertBooking('CONFIRMED',  { arrival: at(1),  departure: at(2), guestName: 'Demain' });

    const { reservations } = await overview(auth);
    expect(names(reservations.arrivals)).toEqual(['Arrive']);
    expect(names(reservations.departures)).toEqual(['Part']);
    expect(names(reservations.staying)).toEqual(['Reste']);
    expect(reservations).toMatchObject({ takenRooms: 2, totalRooms: 5 });
    expect(reservations.week).toHaveLength(7);
    expect(reservations.week.find((d: { date: string }) => d.date === today())).toMatchObject({ takenRooms: 2, arrivals: 1, departures: 1 });
  });

  it('fait remonter aujourd’hui les retards, et libère la chambre d’un départ anticipé', async () => {
    const { auth } = await createStaff('GERANT');
    await insertBooking('CHECKED_IN', { arrival: at(-20), departure: at(-15), guestName: 'Pas parti' });
    await insertBooking('CONFIRMED',  { arrival: at(-1), departure: at(2), guestName: 'Pas arrivé' });
    const early = await insertBooking('CHECKED_OUT_PAID', { arrival: at(-3), departure: at(3), guestName: 'Parti plus tôt' });
    await prisma.booking.update({ where: { id: early.booking.id }, data: { checkedOutAt: noonOf(addDaysTo(today(), -1)) } });

    const { reservations } = await overview(auth);
    expect(names(reservations.departures)).toEqual(['Pas parti']);
    expect(names(reservations.arrivals)).toEqual(['Pas arrivé']);
    expect(reservations.staying).toEqual([]);

    const yesterday = await overview(auth, addDaysTo(today(), -1));
    expect(names(yesterday.reservations.departures)).toEqual(['Parti plus tôt']);
  });

  it('calcule la trésorerie de la journée, virements à part', async () => {
    const { auth } = await createStaff('ADMIN');
    const day = addDaysTo(today(), -1);
    const [main, small] = [await accountId(MAIN), await accountId(SMALL)];
    await ledgerService.postEntry({ source: 'CONTRIBUTION', date: noonOf(addDaysTo(day, -1)), lines: [{ accountId: main, debit: 100_000 }, { accountCode: '101000', credit: 100_000 }] });
    await ledgerService.postEntry({ source: 'CONTRIBUTION', date: businessDayBounds(day).start, lines: [{ accountId: main, debit: 50_000 }, { accountCode: '101000', credit: 50_000 }] });
    await ledgerService.postEntry({ source: 'TRANSFER', date: noonOf(day), lines: [{ accountId: small, debit: 30_000 }, { accountId: main, credit: 30_000 }] });
    await ledgerService.postEntry({ source: 'CONTRIBUTION', date: businessDayBounds(day).end, lines: [{ accountId: main, debit: 7_000 }, { accountCode: '101000', credit: 7_000 }] });

    const { treasury } = await overview(auth, day);
    const of = (id: string) => treasury.accounts.find((a: { id: string }) => a.id === id);
    expect(of(main)).toMatchObject({ opening: 100_000, totalIn: 50_000, totalOut: 0, transfers: -30_000, closing: 120_000 });
    expect(of(small)).toMatchObject({ opening: 0, totalIn: 0, totalOut: 0, transfers: 30_000, closing: 30_000 });

    expect((await overview(auth, addDaysTo(today(), 1))).treasury).toEqual({ isFuture: true, accounts: [] });
  });

  it('limite trésorerie et dépenses aux comptes du rôle', async () => {
    const admin = await createStaff('ADMIN');
    const gerant = await createStaff('GERANT');
    const [main, small] = [await accountId(MAIN), await accountId(SMALL)];
    const category = await prisma.expenseCategory.findFirstOrThrow({ where: { isActive: true } });
    for (const [description, paidFromId] of [['Marché', small], ['Travaux', main]]) {
      await prisma.expense.create({ data: { description, amount: 10_000, categoryId: category.id, paidFromId } });
    }
    await prisma.expense.create({ data: { description: 'Hier', amount: 1, categoryId: category.id, paidFromId: small, incurredAt: noonOf(addDaysTo(today(), -1)) } });

    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'GERANT' } });
    await prisma.roleLedgerAccount.create({ data: { roleId: role.id, accountId: small } });
    invalidateTreasuryAccessCache();
    try {
      const limited = await overview(gerant.auth);
      expect(limited.treasury.accounts.map((a: { id: string }) => a.id)).toEqual([small]);
      expect(limited.expenses).toMatchObject({ total: 10_000, items: [{ description: 'Marché' }] });

      const full = await overview(admin.auth);
      expect(full.treasury.accounts.length).toBeGreaterThan(1);
      expect(full.expenses.total).toBe(20_000);
    } finally {
      await prisma.roleLedgerAccount.deleteMany({ where: { roleId: role.id } });
      invalidateTreasuryAccessCache();
    }
  });

  it('ne renvoie pas une partie dont le rôle n’a pas la permission', async () => {
    invalidatePermissionCache();
    const { auth } = await createStaff('HOUSEKEEPING');
    const body = await overview(auth);
    expect(body.treasury).toBeNull();
    expect(body.reservations).not.toBeNull();
    await request(app).get('/api/daily-overview?date=2026-02-31').set(auth).expect(400);
    await request(app).get('/api/daily-overview').expect(401);
  });
});
