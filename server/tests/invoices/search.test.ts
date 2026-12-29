import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff, insertBooking, insertInvoice } from '../helpers/factories';

type Auth = { Authorization: string };

async function invoiceFor(guestName: string, number: string | null) {
  const { booking, guest } = await insertBooking('CONFIRMED', { guestName });
  const { id } = await insertInvoice(booking.id, guest.id, 'PENDING');
  await prisma.invoice.update({ where: { id }, data: { number, ...(number ? {} : { validatedAt: null }) } });
  return id;
}

async function search(auth: Auth, query: Record<string, string | number>) {
  const res = await request(app).get('/api/invoices').query(query).set(auth).expect(200);
  return { ids: (res.body.data as { id: string }[]).map(i => i.id), total: res.body.meta.total as number };
}

describe('Recherche de factures', () => {
  beforeEach(resetDb);

  it('trouve par numéro ou nom du client, sans tenir compte de la casse, brouillons compris', async () => {
    const { auth } = await createStaff('MANAGER');
    const draft = await invoiceFor('Rakoto Jean', null);
    const issued = await invoiceFor('Rabe Marie', 'FAC-TEST-0042');

    expect(await search(auth, { search: 'rakoto' })).toEqual({ ids: [draft], total: 1 });
    expect(await search(auth, { search: ' fac-test-0042 ' })).toEqual({ ids: [issued], total: 1 });
    expect(await search(auth, { search: 'inconnu' })).toEqual({ ids: [], total: 0 });
    expect((await search(auth, { search: '' })).total).toBe(2);
  });

  it('cherche dans toutes les factures, pas seulement la page affichée, et se combine aux filtres', async () => {
    const { auth } = await createStaff('MANAGER');
    const target = await invoiceFor('Rakoto Jean', null);
    await prisma.invoice.update({ where: { id: target }, data: { issuedAt: new Date('2020-01-01') } });
    await invoiceFor('Rabe Marie', 'FAC-TEST-0001');

    expect((await search(auth, { limit: 1 })).ids).not.toContain(target);
    expect((await search(auth, { limit: 1, search: 'rakoto' })).ids).toEqual([target]);
    expect((await search(auth, { search: 'rakoto', status: 'paid' })).total).toBe(0);
  });
});
