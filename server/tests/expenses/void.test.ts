import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';
import { accountId, balance, totals } from '../helpers/ledger';
import { invalidateTreasuryAccessCache } from '../../src/lib/treasuryAccess';

type Staff = Awaited<ReturnType<typeof createStaff>>;

const MAIN = '530000';
const reason = 'Montant erroné';

async function createExpense(staff: Staff) {
  const category = await prisma.expenseCategory.findFirstOrThrow({ where: { isActive: true }, include: { account: true } });
  const res = await request(app).post('/api/expenses').set(staff.auth)
    .send({ categoryId: category.id, amount: 25_000, description: 'Savon', paidFromId: await accountId(MAIN) }).expect(201);
  return { id: res.body.id as string, category };
}

const voidIt = (staff: Staff, id: string, body: object = { reason }) =>
  request(app).post(`/api/expenses/${id}/void`).set(staff.auth).send(body);

describe('Dépenses — annulation', () => {
  beforeEach(resetDb);

  it('contre-passe l\'écriture, garde la dépense et la sort des totaux', async () => {
    const manager = await createStaff('MANAGER');
    const { id, category } = await createExpense(manager);
    expect(await balance(MAIN)).toBe(-25_000);

    const res = await voidIt(manager, id).expect(200);
    expect(res.body).toMatchObject({ id, voidReason: reason, voidedBy: { id: manager.user.id } });
    expect(res.body.voidedAt).toBeTruthy();

    expect(await balance(MAIN)).toBe(0);
    expect(await balance(category.account.code)).toBe(0);
    expect(await totals()).toEqual({ debit: 50_000, credit: 50_000 });
    const sources = await prisma.journalEntry.findMany({ where: { relatedExpenseId: id }, select: { source: true } });
    expect(sources.map(s => s.source).sort()).toEqual(['EXPENSE', 'EXPENSE_VOID']);

    const list = await request(app).get('/api/expenses').set(manager.auth).expect(200);
    expect(list.body.data).toHaveLength(1);
    const summary = await request(app).get('/api/ledger/summary').set(manager.auth).expect(200);
    expect(summary.body.totalExpenses).toBe(0);
    const daily = await request(app).get('/api/daily-overview').set(manager.auth).expect(200);
    expect(daily.body.expenses).toEqual({ items: [], total: 0 });
  });

  it('contre-passe le compte d\'origine même si la catégorie a changé de compte', async () => {
    const manager = await createStaff('MANAGER');
    const { id, category } = await createExpense(manager);
    const other = await prisma.ledgerAccount.findFirstOrThrow({ where: { type: 'EXPENSE', id: { not: category.accountId } } });
    await prisma.expenseCategory.update({ where: { id: category.id }, data: { accountId: other.id } });
    try {
      await voidIt(manager, id).expect(200);
      expect(await balance(category.account.code)).toBe(0);
      expect(await balance(other.code)).toBe(0);
    } finally {
      await prisma.expenseCategory.update({ where: { id: category.id }, data: { accountId: category.accountId } });
    }
  });

  it('n\'annule qu\'une fois, même avec des demandes simultanées', async () => {
    const manager = await createStaff('MANAGER');
    const { id } = await createExpense(manager);
    const statuses = (await Promise.all([voidIt(manager, id), voidIt(manager, id), voidIt(manager, id)])).map(r => r.status).sort();
    expect(statuses).toEqual([200, 409, 409]);
    expect(await balance(MAIN)).toBe(0);
  });

  it('exige un motif, la permission et une dépense existante', async () => {
    const manager = await createStaff('MANAGER');
    const gerant = await createStaff('GERANT');
    const { id } = await createExpense(manager);
    await voidIt(manager, id, { reason: '  ' }).expect(400);
    await voidIt(gerant, id).expect(403);
    await voidIt(manager, 'inconnue').expect(404);
    expect(await balance(MAIN)).toBe(-25_000);
  });

  it('refuse une dépense dont l\'écriture a déjà été corrigée à la main', async () => {
    const manager = await createStaff('MANAGER');
    const { id } = await createExpense(manager);
    await prisma.journalEntry.create({ data: { number: 'JE-TEST-9999', source: 'MANUAL', relatedExpenseId: id } });
    await voidIt(manager, id).expect(409);
  });

  it('refuse une dépense payée depuis un compte où le rôle ne peut pas payer', async () => {
    const admin = await createStaff('ADMIN');
    const manager = await createStaff('MANAGER');
    const { id } = await createExpense(admin);
    const role = await prisma.role.findUniqueOrThrow({ where: { name: 'MANAGER' } });
    const perm = await prisma.permission.findUniqueOrThrow({ where: { key: 'ledger.access_all_accounts' } });
    const granted = await prisma.rolePermission.findUnique({ where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } } });
    const { invalidatePermissionCache } = await import('../../src/lib/permissions');
    if (granted) await prisma.rolePermission.delete({ where: { id: granted.id } });
    await prisma.roleLedgerAccount.create({ data: { roleId: role.id, accountId: await accountId('531100') } });
    invalidatePermissionCache();
    invalidateTreasuryAccessCache();
    try {
      await voidIt(manager, id).expect(403);
      expect(await balance(MAIN)).toBe(-25_000);
    } finally {
      await prisma.roleLedgerAccount.deleteMany({ where: { roleId: role.id } });
      if (granted) await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
      invalidatePermissionCache();
      invalidateTreasuryAccessCache();
    }
  });
});
