import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';
import { accountId } from '../helpers/ledger';
import { invalidateTreasuryAccessCache } from '../../src/lib/treasuryAccess';
import { invalidatePermissionCache } from '../../src/lib/permissions';

type Auth = { Authorization: string };

const MAIN = '530000';
const SMALL = '531100';

async function insertExpense(description: string, paidFromId: string) {
  const category = await prisma.expenseCategory.findFirstOrThrow({ where: { isActive: true } });
  return prisma.expense.create({ data: { description, amount: 10_000, categoryId: category.id, paidFromId } });
}

const listed = async (auth: Auth) =>
  (await request(app).get('/api/expenses').set(auth).expect(200)).body.data.map((e: { description: string }) => e.description).sort();

describe('Dépenses — visibilité selon les trésoreries du rôle', () => {
  beforeEach(resetDb);

  it('sans expenses.view_all_accounts, un rôle limité ne voit que les dépenses de ses trésoreries', async () => {
    const manager = await createStaff('MANAGER');
    const gerant = await createStaff('GERANT');
    const housekeeping = await createStaff('HOUSEKEEPING');
    const small = await accountId(SMALL);
    await insertExpense('Caisse principale', await accountId(MAIN));
    await insertExpense('Petite caisse', small);

    const gerantRole = await prisma.role.findUniqueOrThrow({ where: { name: 'GERANT' } });
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: 'expenses.view_all_accounts' } });
    await prisma.roleLedgerAccount.create({ data: { roleId: gerantRole.id, accountId: small } });
    invalidateTreasuryAccessCache();
    try {
      expect(await listed(gerant.auth)).toEqual(['Petite caisse']);
      expect(await listed(manager.auth)).toEqual(['Caisse principale', 'Petite caisse']);
      // Rôle sans restriction de trésorerie : voit tout, comme avant.
      expect(await listed(housekeeping.auth)).toEqual(['Caisse principale', 'Petite caisse']);

      await prisma.rolePermission.create({ data: { roleId: gerantRole.id, permissionId: permission.id } });
      invalidatePermissionCache();
      expect(await listed(gerant.auth)).toEqual(['Caisse principale', 'Petite caisse']);
    } finally {
      await prisma.rolePermission.deleteMany({ where: { roleId: gerantRole.id, permissionId: permission.id } });
      await prisma.roleLedgerAccount.deleteMany({ where: { roleId: gerantRole.id } });
      invalidatePermissionCache();
      invalidateTreasuryAccessCache();
    }
  });
});
