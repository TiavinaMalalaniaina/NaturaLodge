import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { bookingBody, createGuest, createRoom, createStaff, day } from '../helpers/factories';
import { accountId, balance, totals } from '../helpers/ledger';
import { legacyDeposit } from '../helpers/legacyDeposit';

// La facture du séjour en brouillon sert de folio : l'argent s'y encaisse pendant le séjour, en
// avance reçue (419100), rapprochée de la créance au visa du check-out.

type Auth = { Authorization: string };

// Séjour 2 nuits × 100 000 Ar, TVA 20 % → total 240 000.
const TOTAL = 240_000;

async function staff() {
  const [gerant, manager] = [await createStaff('GERANT'), await createStaff('MANAGER')];
  return { gerant: gerant.auth, manager: manager.auth };
}

async function stay(auth: Auth) {
  const guest = await createGuest();
  const room = await createRoom();
  const bookingId = (await request(app).post('/api/bookings').set(auth).send(bookingBody(guest.id, [room.id], day(-1), day(1))).expect(201)).body.id as string;
  const invoiceId = (await request(app).get(`/api/invoices/booking/${bookingId}`).set(auth).expect(200)).body.id as string;
  return { bookingId, invoiceId };
}

async function pay(auth: Auth, invoiceId: string, amount: number) {
  return request(app).post(`/api/invoices/${invoiceId}/payments`).set(auth).send({ amount, method: 'CASH', accountId: await accountId('530000') });
}

const receiveDeposit = (auth: Auth, bookingId: string, amount: number) => legacyDeposit(auth, bookingId, amount);

const setStatus = (auth: Auth, bookingId: string, status: string, extra: object = {}) =>
  request(app).patch(`/api/bookings/${bookingId}/status`).set(auth).send({ status, ...extra });

const invoice = (id: string) => prisma.invoice.findUniqueOrThrow({ where: { id } });
const bookingOf = async (auth: Auth, id: string) => (await request(app).get(`/api/bookings/${id}`).set(auth).expect(200)).body;

async function expectBalanced() {
  const { debit, credit } = await totals();
  expect(debit).toBe(credit);
}

describe('Encaissement sur le brouillon de séjour', () => {
  beforeEach(resetDb);

  it('l’argent entre en caisse comme avance reçue (419100), sans créance ni chiffre d’affaires', async () => {
    const { gerant } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);

    expect((await pay(gerant, invoiceId, 100_000)).status).toBe(201);

    expect(await balance('530000')).toBe(100_000);
    expect(await balance('419100')).toBe(-100_000);
    expect(await balance('411000')).toBe(0);
    expect(await balance('706000')).toBe(0);
    expect(await invoice(invoiceId)).toMatchObject({ validatedAt: null, number: null, status: 'PARTIALLY_PAID' });
    expect((await bookingOf(gerant, bookingId)).paymentStatus).toBe('partially_paid');

    await pay(gerant, invoiceId, TOTAL - 100_000);
    expect((await bookingOf(gerant, bookingId)).paymentStatus).toBe('paid');
  });

  it('un GERANT fait le check-out d’un séjour réglé sur le brouillon : avances rapprochées, tout soldé', async () => {
    const { gerant } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    await pay(gerant, invoiceId, TOTAL);

    await setStatus(gerant, bookingId, 'CHECKED_OUT').expect(200);

    expect((await bookingOf(gerant, bookingId)).status).toBe('CHECKED_OUT_PAID');
    expect(await invoice(invoiceId)).toMatchObject({ status: 'PAID', totalAmount: TOTAL });
    expect((await invoice(invoiceId)).number).not.toBeNull();
    expect(await balance('419100')).toBe(0);
    expect(await balance('411000')).toBe(0);
    expect(await balance('530000')).toBe(TOTAL);
    await expectBalanced();
  });

  it('un GERANT ne fait pas le check-out d’un séjour réglé en partie (403)', async () => {
    const { gerant } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    await pay(gerant, invoiceId, TOTAL - 1);

    await setStatus(gerant, bookingId, 'CHECKED_OUT').expect(403);
    expect((await invoice(invoiceId)).validatedAt).toBeNull();
  });

  it('on ne peut plus émettre de facture d’acompte : l’argent se paie sur le brouillon', async () => {
    const { gerant, manager } = await staff();
    const { bookingId } = await stay(gerant);
    for (const auth of [gerant, manager]) {
      await request(app).post('/api/invoices/deposit').set(auth)
        .send({ bookingId, amount: 100_000, method: 'CASH', accountId: await accountId('530000') }).expect(404);
    }
    expect(await prisma.invoice.count({ where: { bookingId, kind: 'DEPOSIT' } })).toBe(0);
    expect(await prisma.permission.count({ where: { key: 'invoices.issue_deposit' } })).toBe(0);
  });

  it('transition : un ancien acompte et des paiements sur le brouillon se déduisent ensemble au check-out', async () => {
    const { gerant } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    expect((await receiveDeposit(gerant, bookingId, 100_000)).status).toBe(201);
    expect((await invoice(invoiceId)).status).toBe('PARTIALLY_PAID');
    expect((await pay(gerant, invoiceId, TOTAL - 100_000)).status).toBe(201);
    expect((await bookingOf(gerant, bookingId)).paymentStatus).toBe('paid');

    await setStatus(gerant, bookingId, 'CHECKED_OUT').expect(200);

    expect(await invoice(invoiceId)).toMatchObject({ status: 'PAID', totalAmount: TOTAL - 100_000 });
    expect(await balance('419100')).toBe(0);
    expect(await balance('411000')).toBe(0);
    expect(await balance('530000')).toBe(TOTAL);
    await expectBalanced();
  });

  it('le trop-perçu compte aussi les acomptes en attente (refusé sans permission)', async () => {
    const { gerant } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    expect((await receiveDeposit(gerant, bookingId, 100_000)).status).toBe(201);

    expect((await pay(gerant, invoiceId, TOTAL - 100_000 + 1)).status).toBe(403);
    expect((await pay(gerant, invoiceId, TOTAL - 100_000)).status).toBe(201);
  });
});

describe('Annulation d’un paiement du brouillon', () => {
  beforeEach(resetDb);

  it('avant le visa : l’avance ressort de 419100', async () => {
    const { gerant, manager } = await staff();
    const { invoiceId } = await stay(gerant);
    const paymentId = (await pay(gerant, invoiceId, 100_000)).body.payments[0].id as string;

    await request(app).delete(`/api/invoices/${invoiceId}/payments/${paymentId}`).set(manager).expect(200);

    expect(await balance('419100')).toBe(0);
    expect(await balance('530000')).toBe(0);
    expect(await balance('411000')).toBe(0);
    expect((await invoice(invoiceId)).status).toBe('PENDING');
  });

  it('après le visa : elle rouvre la créance, comme un encaissement ordinaire', async () => {
    const { gerant, manager } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    const paymentId = (await pay(gerant, invoiceId, TOTAL)).body.payments[0].id as string;
    await setStatus(gerant, bookingId, 'CHECKED_OUT').expect(200);

    await request(app).delete(`/api/invoices/${invoiceId}/payments/${paymentId}`).set(manager).expect(200);

    expect(await balance('419100')).toBe(0);
    expect(await balance('411000')).toBe(TOTAL);
    expect(await balance('530000')).toBe(0);
    expect((await bookingOf(gerant, bookingId)).status).toBe('CHECKED_OUT_UNPAID');
    await expectBalanced();
  });
});

describe('Annulation d’une réservation dont le brouillon a reçu de l’argent', () => {
  beforeEach(resetDb);

  it('la facture est émise puis annulée par un avoir : part retenue en frais, le reste se rend', async () => {
    const { gerant, manager } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    await pay(gerant, invoiceId, 100_000);

    await setStatus(manager, bookingId, 'CANCELLED').expect(200);

    expect(await invoice(invoiceId)).toMatchObject({ status: 'CANCELLED' });
    expect((await invoice(invoiceId)).number).not.toBeNull();
    const credit = await prisma.invoice.findFirstOrThrow({ where: { kind: 'CREDIT_NOTE', relatesToInvoiceId: invoiceId } });
    expect(credit.totalAmount).toBe(TOTAL * 0.7);

    await request(app).post(`/api/invoices/${credit.id}/validate`).set(manager).expect(200);
    // Retenu : 30 % du séjour = 72 000 ; payé 100 000 → 28 000 à rendre.
    expect((await pay(gerant, credit.id, 28_001)).status).toBe(409);
    expect((await pay(gerant, credit.id, 28_000)).status).toBe(201);
    expect(await balance('419100')).toBe(0);
    expect(await balance('411000')).toBe(0);
    expect(await balance('708500')).toBe(-60_000);
    expect(await balance('530000')).toBe(72_000);
    await expectBalanced();
  });

  it('sans argent reçu mais avec un paiement annulé : brouillon marqué annulé, ni numéro ni avoir', async () => {
    const { gerant, manager } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    const paymentId = (await pay(gerant, invoiceId, 50_000)).body.payments[0].id as string;
    await request(app).delete(`/api/invoices/${invoiceId}/payments/${paymentId}`).set(manager).expect(200);

    await setStatus(manager, bookingId, 'CANCELLED').expect(200);

    expect(await invoice(invoiceId)).toMatchObject({ status: 'CANCELLED', number: null, validatedAt: null });
    expect(await prisma.invoice.count({ where: { kind: 'CREDIT_NOTE' } })).toBe(0);
    await expectBalanced();
  });

  it('sans aucun paiement : le brouillon disparaît, et revient si l’annulation est annulée', async () => {
    const { gerant, manager } = await staff();
    const { bookingId } = await stay(gerant);

    await setStatus(manager, bookingId, 'CANCELLED').expect(200);
    expect(await prisma.invoice.count({ where: { bookingId } })).toBe(0);

    await setStatus(manager, bookingId, 'AWAITING').expect(200);
    expect(await prisma.invoice.findFirst({ where: { bookingId, kind: 'STANDARD', validatedAt: null } })).not.toBeNull();
  });

  it('un brouillon qui a reçu des paiements ne se supprime pas', async () => {
    const { gerant, manager } = await staff();
    const { invoiceId } = await stay(gerant);
    await pay(gerant, invoiceId, 10_000);

    await request(app).delete(`/api/invoices/${invoiceId}`).set(manager).expect(409);
    await request(app).post(`/api/invoices/${invoiceId}/cancel`).set(manager).send({}).expect(409);
  });
});

describe('Suivi des avances', () => {
  beforeEach(resetDb);

  it('acompte attendu et avances en cours comptent l’argent reçu sur le brouillon', async () => {
    const { gerant, manager } = await staff();
    const { bookingId, invoiceId } = await stay(gerant);
    await pay(gerant, invoiceId, 100_000);

    const status = (await request(app).get(`/api/invoices/deposits/status/${bookingId}`).set(gerant).expect(200)).body;
    expect(status).toMatchObject({ expected: 100_000, received: 100_000, remaining: 0 });

    const outstanding = (await request(app).get('/api/invoices/deposits/outstanding').set(manager).expect(200)).body;
    expect(outstanding).toHaveLength(1);
    expect(outstanding[0]).toMatchObject({ id: invoiceId, kind: 'STANDARD', totalAmount: 100_000 });
  });
});
