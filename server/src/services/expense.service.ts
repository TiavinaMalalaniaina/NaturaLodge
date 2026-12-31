import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { ConflictError, NotFoundError } from '../errors/AppError';
import { CreateExpenseInput, ExpenseListParams } from '../validation/expense.schema';
import { businessDayBounds } from '../lib/businessDay';
import * as ledgerService from './ledger.service';
import { assertCanUseCashAccount, visibleCashAccountIds } from '../lib/treasuryAccess';
import { roleHasPermission } from '../lib/permissions';

const include = {
  category:   { select: { id: true, name: true } },
  paidFrom:   { select: { id: true, code: true, name: true } },
  approvedBy: { select: { id: true, name: true, role: true } },
  voidedBy:   { select: { id: true, name: true } },
};

// Sans `expenses.view_all_accounts`, un rôle ne voit que les dépenses payées depuis les comptes de
// trésorerie qui lui sont visibles (écran Accès trésorerie), et toujours celles que la personne a
// saisies : payée depuis un compte masqué, une dépense qui disparaît serait saisie deux fois.
async function paidFromFilter(roleName: string, userId: string): Promise<Prisma.ExpenseWhereInput> {
  if (await roleHasPermission(roleName, 'expenses.view_all_accounts')) return {};
  const visible = await visibleCashAccountIds(roleName);
  return visible ? { OR: [{ paidFromId: { in: visible } }, { approvedById: userId }] } : {};
}

export async function list(params: ExpenseListParams, roleName: string, userId: string) {
  const { page, limit, categoryId, dateFrom, dateTo } = params;
  const skip = (page - 1) * limit;

  const where: Prisma.ExpenseWhereInput = {
    ...(await paidFromFilter(roleName, userId)),
    ...(categoryId ? { categoryId } : {}),
    ...(dateFrom || dateTo ? {
      incurredAt: {
        ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
        ...(dateTo   ? { lte: new Date(dateTo) }   : {}),
      },
    } : {}),
  };

  const [expenses, total] = await Promise.all([
    prisma.expense.findMany({ where, include, orderBy: { incurredAt: 'desc' }, skip, take: limit }),
    prisma.expense.count({ where }),
  ]);

  return {
    data: expenses,
    meta: {
      total, page, limit,
      totalPages:  Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
  };
}

// Dépenses d'une journée de l'hôtel, avec la même visibilité que la liste, sans les annulées.
export async function listOfDay(day: string, roleName: string, userId: string) {
  const { start, end } = businessDayBounds(day);
  const items = await prisma.expense.findMany({
    where:   { ...(await paidFromFilter(roleName, userId)), voidedAt: null, incurredAt: { gte: start, lt: end } },
    select:  { id: true, description: true, amount: true, category: include.category, paidFrom: include.paidFrom },
    orderBy: { incurredAt: 'asc' },
  });
  return { items, total: items.reduce((sum, e) => sum + e.amount, 0) };
}

export async function create(data: CreateExpenseInput, approvedById: string, approvedByRole?: string) {
  if (approvedByRole) {
    // Le rôle doit être autorisé à payer une dépense depuis ce compte de trésorerie.
    await assertCanUseCashAccount(approvedByRole, data.paidFromId, 'EXPENSE');
  }
  return prisma.$transaction(async (tx) => {
    const category = await tx.expenseCategory.findUnique({ where: { id: data.categoryId } });
    if (!category)          throw new NotFoundError('Catégorie de dépense');
    if (!category.isActive) throw new ConflictError('Cette catégorie de dépense est désactivée.');

    const expense = await tx.expense.create({
      data: {
        categoryId:  data.categoryId,
        amount:      data.amount,
        description: data.description,
        paidFromId:  data.paidFromId,
        approvedById,
        incurredAt:  data.incurredAt ? new Date(data.incurredAt) : undefined,
      },
      include,
    });

    await ledgerService.postEntry({
      source:           'EXPENSE',
      relatedExpenseId: expense.id,
      postedById:       approvedById,
      memo:             data.description,
      lines: [
        { accountId: category.accountId, debit: data.amount },
        { accountId: data.paidFromId,    credit: data.amount },
      ],
    }, tx);

    return expense;
  });
}

// Contre-passe les lignes de l'écriture d'origine (et non la catégorie, dont le compte a pu changer
// depuis). Datée d'aujourd'hui : une clôture de caisse déjà validée ne bouge pas.
export async function voidExpense(id: string, reason: string, actor: { id: string; role: string }) {
  const visibility = await paidFromFilter(actor.role, actor.id);
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Expense" WHERE "id" = ${id} FOR UPDATE`;
    const expense = await tx.expense.findFirst({ where: { AND: [{ id }, visibility] } });
    if (!expense) throw new NotFoundError('Dépense');
    await assertCanUseCashAccount(actor.role, expense.paidFromId, 'EXPENSE');
    if (expense.voidedAt) throw new ConflictError('Cette dépense est déjà annulée.');

    const entries = await tx.journalEntry.findMany({
      where:   { relatedExpenseId: id },
      include: { lines: true },
    });
    if (entries.length !== 1 || entries[0].source !== 'EXPENSE') {
      throw new ConflictError("L'écriture comptable de cette dépense est absente ou déjà corrigée : annulation impossible.");
    }

    await ledgerService.postEntry({
      source:           'EXPENSE_VOID',
      relatedExpenseId: id,
      postedById:       actor.id,
      memo:             `Annulation dépense — ${expense.description}`,
      lines: entries[0].lines.map(l => ({ accountId: l.accountId, debit: l.credit, credit: l.debit })),
    }, tx);

    return tx.expense.update({
      where: { id },
      data:  { voidedAt: new Date(), voidedById: actor.id, voidReason: reason },
      include,
    });
  });
}

// ─── Catégories de dépense ───────────────────────────────────────
// Configurables par l'ADMIN (voir permission 'expenses.manage_categories') : chacune débite un
// compte de charge précis à la création d'une dépense — remplace l'ancien enum figé.

export async function listCategories() {
  return prisma.expenseCategory.findMany({
    include: { account: { select: { id: true, code: true, name: true } } },
    orderBy: { name: 'asc' },
  });
}

export type CreateCategoryParams = { name: string; accountId: string };

export async function createCategory(params: CreateCategoryParams) {
  const existing = await prisma.expenseCategory.findUnique({ where: { name: params.name } });
  if (existing) throw new ConflictError(`Une catégorie nommée "${params.name}" existe déjà.`);

  const account = await prisma.ledgerAccount.findUnique({ where: { id: params.accountId } });
  if (!account) throw new NotFoundError('Compte comptable');
  if (account.type !== 'EXPENSE') throw new ConflictError('Une catégorie de dépense doit être liée à un compte de type Charge.');

  return prisma.expenseCategory.create({
    data: params,
    include: { account: { select: { id: true, code: true, name: true } } },
  });
}

export type UpdateCategoryParams = { name?: string; accountId?: string; isActive?: boolean };

export async function updateCategory(id: string, params: UpdateCategoryParams) {
  const category = await prisma.expenseCategory.findUnique({ where: { id } });
  if (!category) throw new NotFoundError('Catégorie de dépense');

  if (params.accountId) {
    const account = await prisma.ledgerAccount.findUnique({ where: { id: params.accountId } });
    if (!account) throw new NotFoundError('Compte comptable');
    if (account.type !== 'EXPENSE') throw new ConflictError('Une catégorie de dépense doit être liée à un compte de type Charge.');
  }

  return prisma.expenseCategory.update({
    where: { id },
    data:  params,
    include: { account: { select: { id: true, code: true, name: true } } },
  });
}
