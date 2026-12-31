import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createGuest, createRoom, createStaff, bookingBody, day } from '../helpers/factories';
import { accountId, balance } from '../helpers/ledger';
import { invalidateTreasuryAccessCache } from '../../src/lib/treasuryAccess';
import { invalidatePermissionCache } from '../../src/lib/permissions';

type Auth = { Authorization: string };
type Staff = Awaited<ReturnType<typeof createStaff>>;

const HIDDEN = '530000';
const VISIBLE = '531100';

let admin: Staff;
let gerant: Staff;
let roleId: string;
let addedPermissions: string[] = [];
let removedPermissions: string[] = [];

const configure = (grants: object[]) =>
  request(app).put(`/api/ledger/access/${roleId}`).set(admin.auth).send({ grants });

const permissionId = async (key: string) => (await prisma.permission.findUniqueOrThrow({ where: { key } })).id;

async function grant(key: string) {
  const id = await permissionId(key);
  const existing = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId, permissionId: id } } });
  if (!existing) {
    await prisma.rolePermission.create({ data: { roleId, permissionId: id } });
    addedPermissions.push(id);
  }
  invalidatePermissionCache();
}

async function revoke(key: string) {
  const id = await permissionId(key);
  const { count } = await prisma.rolePermission.deleteMany({ where: { roleId, permissionId: id } });
  if (count) removedPermissions.push(id);
  invalidatePermissionCache();
}

type Usable = { code: string; usages: string[] };
const usable = async (auth: Auth): Promise<Usable[]> =>
  (await request(app).get('/api/ledger/usable-accounts').set(auth).expect(200)).body;
const codesFor = async (auth: Auth, usage: string) => (await usable(auth)).filter(a => a.usages.includes(usage)).map(a => a.code);

async function stayInvoiceId() {
  const guest = await createGuest();
  const room = await createRoom();
  const booking = await request(app).post('/api/bookings').set(admin.auth)
    .send(bookingBody(guest.id, [room.id], day(1), day(3))).expect(201);
  return (await prisma.invoice.findFirstOrThrow({ where: { bookingId: booking.body.id } })).id;
}

const pay = async (auth: Auth, invoiceId: string, code: string, amount = 10_000) =>
  request(app).post(`/api/invoices/${invoiceId}/payments`).set(auth)
    .send({ amount, method: 'CASH', accountId: await accountId(code) });

const spend = async (auth: Auth, code: string) => {
  const category = await prisma.expenseCategory.findFirstOrThrow({ where: { isActive: true } });
  return request(app).post('/api/expenses').set(auth)
    .send({ categoryId: category.id, amount: 5_000, description: 'Savon', paidFromId: await accountId(code) });
};

describe('Accès trésorerie — voir et utiliser sont distincts', () => {
  beforeEach(async () => {
    await resetDb();
    admin = await createStaff('ADMIN');
    gerant = await createStaff('GERANT');
    roleId = (await prisma.role.findUniqueOrThrow({ where: { name: 'GERANT' } })).id;
    addedPermissions = [];
    removedPermissions = [];
  });

  afterEach(async () => {
    await prisma.roleLedgerAccount.deleteMany({ where: { roleId } });
    await prisma.rolePermission.deleteMany({ where: { roleId, permissionId: { in: addedPermissions } } });
    await prisma.rolePermission.createMany({ data: removedPermissions.map(id => ({ roleId, permissionId: id })) });
    invalidatePermissionCache();
    invalidateTreasuryAccessCache();
  });

  it('encaisse sur un compte masqué, sans jamais en montrer le solde ni le relevé', async () => {
    const invoiceId = await stayInvoiceId();
    const hidden = await accountId(HIDDEN);
    await configure([
      { accountId: hidden, canView: false, canReceivePayments: true },
      { accountId: await accountId(VISIBLE) },
    ]).expect(200);

    expect((await pay(gerant.auth, invoiceId, HIDDEN)).status).toBeLessThan(300);
    expect(await balance(HIDDEN)).toBe(10_000);

    const list = await usable(gerant.auth);
    expect(list.find(a => a.code === HIDDEN)!.usages).toEqual(['PAYMENT']);
    expect(list.every(a => !('balance' in a))).toBe(true);

    const visible = await request(app).get('/api/ledger/cash-accounts').set(gerant.auth).expect(200);
    expect(visible.body.map((a: Usable) => a.code)).toEqual([VISIBLE]);
    await request(app).get('/api/ledger/entries').query({ accountId: hidden }).set(gerant.auth).expect(403);
    await request(app).post('/api/cash-closings').set(gerant.auth).send({ accountId: hidden }).expect(403);
  });

  it('un compte coché pour un usage exclut les autres comptes, même visibles', async () => {
    const invoiceId = await stayInvoiceId();
    await configure([
      { accountId: await accountId(HIDDEN), canView: false, canReceivePayments: true },
      { accountId: await accountId(VISIBLE) },
    ]).expect(200);
    expect(await codesFor(gerant.auth, 'PAYMENT')).toEqual([HIDDEN]);
    expect((await pay(gerant.auth, invoiceId, VISIBLE)).status).toBe(403);
    // Aucune case « Rembourser » : le compte visible convient, pas le masqué.
    expect(await codesFor(gerant.auth, 'REFUND')).toEqual([VISIBLE]);
  });

  it('encaisser ne donne pas le droit de rembourser', async () => {
    const invoiceId = await stayInvoiceId();
    const hidden = await accountId(HIDDEN);
    await configure([{ accountId: hidden, canView: false, canReceivePayments: true }]).expect(200);
    const refund = () => request(app).post(`/api/invoices/${invoiceId}/refunds`).set(gerant.auth)
      .send({ amount: 1_000, method: 'CASH', accountId: hidden });
    await refund().expect(403);
    await configure([{ accountId: hidden, canView: false, canReceivePayments: true, canRefund: true }]).expect(200);
    // Le droit passe ; c'est l'état de la facture (brouillon) qui refuse.
    await refund().expect(409);
  });

  it('paie une dépense depuis un compte masqué, et la voit ensuite, contrairement à celles des autres', async () => {
    await grant('expenses.create');
    await configure([{ accountId: await accountId(HIDDEN), canView: false, canPayExpenses: true }]).expect(200);
    await spend(admin.auth, HIDDEN).then(r => expect(r.status).toBe(201));
    const mine = await spend(gerant.auth, HIDDEN);
    expect(mine.status).toBe(201);
    expect((await spend(gerant.auth, VISIBLE)).status).toBe(403);
    const listed = await request(app).get('/api/expenses').set(gerant.auth).expect(200);
    expect(listed.body.data.map((e: { id: string }) => e.id)).toEqual([mine.body.id]);
  });

  it('propose les comptes d’encaissement même sans la permission de consulter la trésorerie', async () => {
    await revoke('ledger.view_cash_accounts');
    await request(app).get('/api/ledger/cash-accounts').set(gerant.auth).expect(403);
    expect(await codesFor(gerant.auth, 'PAYMENT')).toContain(HIDDEN);
    await revoke('invoices.record_payment');
    expect(await codesFor(gerant.auth, 'PAYMENT')).toEqual([]);
  });

  it('virement depuis un compte masqué coché au départ', async () => {
    await grant('ledger.transfer');
    const from = await accountId(HIDDEN);
    const to = await accountId(VISIBLE);
    await configure([{ accountId: from, canView: false, canTransferFrom: true }, { accountId: to }]).expect(200);
    const transfer = (a: string, b: string) => request(app).post('/api/ledger/transfer').set(gerant.auth)
      .send({ fromAccountId: a, toAccountId: b, amount: 1_000 });
    await transfer(from, to).expect(201);
    await transfer(to, from).expect(403);
  });

  it('garde le sens des anciennes configurations et refuse une ligne sans aucun droit', async () => {
    await prisma.roleLedgerAccount.create({ data: { roleId, accountId: await accountId(VISIBLE) } });
    invalidateTreasuryAccessCache();
    expect(await codesFor(gerant.auth, 'PAYMENT')).toEqual([VISIBLE]);
    await configure([{ accountId: await accountId(VISIBLE), canView: false }]).expect(400);
  });
});
