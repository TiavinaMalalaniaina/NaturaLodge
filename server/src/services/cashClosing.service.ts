import { JournalSource, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { LOCK_KEYS, lockForTransaction } from '../lib/advisoryLock';
import { nextDocumentNumber } from '../lib/documentNumber';
import { businessDateOf, businessDayBounds, fromDbDate, toDbDate } from '../lib/businessDay';
import { assertCanViewCashAccount, cashAccountVisibilityFilter } from '../lib/treasuryAccess';
import { roleHasPermission } from '../lib/permissions';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors/AppError';
import * as ledgerService from './ledger.service';

// Clôtures de caisse (docs/conception/CAISSES.md). Une clôture arrête une caisse à l'instant du
// comptage (`cutoffAt`) ; sa période est ]cutoffAt de la clôture APP validée précédente, cutoffAt].
// Le théorique vient toujours du grand livre ; à la validation, l'écart est passé en écriture
// CASH_ADJUSTMENT datée de `cutoffAt`, si bien que la clôture suivante repart du montant compté.
// Les clôtures IMPORT (rapports Messenger) sont indicatives : jamais d'écriture, jamais d'arrêt
// précédent pour une clôture APP.

export type Actor = { id: string; role: string };

const SHORTAGE_ACCOUNT = '658000';
const SURPLUS_ACCOUNT  = '758000';

type MovementNature =
  | 'PAYMENT_IN' | 'REFUND' | 'PAYMENT_VOID' | 'EXPENSE' | 'EXPENSE_VOID' | 'TRANSFER_IN' | 'TRANSFER_OUT'
  | 'CONTRIBUTION' | 'MANUAL' | 'CASH_ADJUSTMENT' | 'OTHER';

function natureOf(source: JournalSource, debit: number): MovementNature {
  switch (source) {
    case 'PAYMENT':         return debit > 0 ? 'PAYMENT_IN' : 'REFUND';
    case 'PAYMENT_VOID':    return 'PAYMENT_VOID';
    case 'EXPENSE':         return 'EXPENSE';
    case 'EXPENSE_VOID':    return 'EXPENSE_VOID';
    case 'TRANSFER':        return debit > 0 ? 'TRANSFER_IN' : 'TRANSFER_OUT';
    case 'CONTRIBUTION':    return 'CONTRIBUTION';
    case 'MANUAL':          return 'MANUAL';
    case 'CASH_ADJUSTMENT': return 'CASH_ADJUSTMENT';
    default:                return 'OTHER';
  }
}

// ─── Calculs grand livre ─────────────────────────────────────────

async function balanceAt(client: Prisma.TransactionClient | typeof prisma, accountId: string, at: Date | null) {
  if (!at) return 0;
  const agg = await client.journalLine.aggregate({
    where: { accountId, entry: { date: { lte: at } } },
    _sum:  { debit: true, credit: true },
  });
  return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
}

async function balanceBefore(client: Prisma.TransactionClient | typeof prisma, accountId: string, before: Date) {
  const agg = await client.journalLine.aggregate({
    where: { accountId, entry: { date: { lt: before } } },
    _sum:  { debit: true, credit: true },
  });
  return (agg._sum.debit ?? 0) - (agg._sum.credit ?? 0);
}

async function periodMovements(
  client: Prisma.TransactionClient | typeof prisma,
  accountId: string, from: Date | null, to: Date, excludeEntryId?: string | null,
) {
  return client.journalLine.findMany({
    where: {
      accountId,
      entry: {
        date: { ...(from ? { gt: from } : {}), lte: to },
        ...(excludeEntryId ? { id: { not: excludeEntryId } } : {}),
      },
    },
    include: {
      entry: { select: { id: true, number: true, date: true, source: true, memo: true, postedBy: { select: { id: true, name: true } } } },
    },
    orderBy: { entry: { date: 'asc' } },
  });
}

type Movements = Awaited<ReturnType<typeof periodMovements>>;

function summarize(opening: number, lines: Movements) {
  const totalIn  = lines.reduce((s, l) => s + l.debit, 0);
  const totalOut = lines.reduce((s, l) => s + l.credit, 0);
  const groups = new Map<MovementNature, { nature: MovementNature; totalIn: number; totalOut: number; count: number }>();
  for (const l of lines) {
    const nature = natureOf(l.entry.source, l.debit);
    const g = groups.get(nature) ?? { nature, totalIn: 0, totalOut: 0, count: 0 };
    g.totalIn += l.debit; g.totalOut += l.credit; g.count += 1;
    groups.set(nature, g);
  }
  return {
    openingBalance:  opening,
    totalIn, totalOut,
    expectedBalance: opening + totalIn - totalOut,
    groups: [...groups.values()],
    movements: lines.map(l => ({
      id:       l.id,
      date:     l.entry.date,
      number:   l.entry.number,
      nature:   natureOf(l.entry.source, l.debit),
      memo:     l.entry.memo ?? l.description,
      postedBy: l.entry.postedBy,
      amountIn:  l.debit,
      amountOut: l.credit,
    })),
  };
}

// Arrêt précédent d'une caisse : la dernière clôture APP validée (les IMPORT ne comptent pas).
async function previousCutoff(client: Prisma.TransactionClient | typeof prisma, accountId: string, excludeId?: string) {
  const prev = await client.cashClosing.findFirst({
    where:   { accountId, source: 'APP', status: 'VALIDATED', ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: { cutoffAt: 'desc' },
    select:  { cutoffAt: true, number: true },
  });
  return prev?.cutoffAt ?? null;
}

async function lockClosing(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "CashClosing" WHERE "id" = ${id} FOR UPDATE`;
  const closing = await tx.cashClosing.findUnique({ where: { id }, include: { account: { select: { id: true, code: true, name: true } } } });
  if (!closing) throw new NotFoundError('Clôture de caisse');
  if (closing.source === 'IMPORT') throw new ConflictError('Une clôture importée est indicative et ne peut pas être modifiée.');
  return closing;
}

async function assertCashDrawer(accountId: string) {
  const account = await prisma.ledgerAccount.findUnique({ where: { id: accountId } });
  if (!account) throw new NotFoundError('Compte de trésorerie');
  if (!account.isCashAccount || !account.isActive) throw new ConflictError('Seul un compte de trésorerie actif peut être clôturé.');
  if (!account.allowedMethods.includes('CASH')) {
    throw new ConflictError('La clôture concerne les caisses d\'espèces ; les comptes bancaires et mobile money viendront plus tard.');
  }
  return account;
}

// ─── Cycle de vie ────────────────────────────────────────────────

// Ouvre la clôture DRAFT de la caisse, ou reprend celle qui est déjà en cours.
export async function open(accountId: string, actor: Actor) {
  await assertCanViewCashAccount(actor.role, accountId);
  await assertCashDrawer(accountId);

  const id = await prisma.$transaction(async (tx) => {
    await lockForTransaction(tx, LOCK_KEYS.cashClosing);
    const pending = await tx.cashClosing.findFirst({
      where: { accountId, source: 'APP', status: { in: ['DRAFT', 'SUBMITTED'] } },
      select: { id: true },
    });
    if (pending) return pending.id;

    const today = businessDateOf(new Date());
    const existing = await tx.cashClosing.findUnique({
      where: { accountId_businessDate: { accountId, businessDate: toDbDate(today) } },
      select: { number: true, source: true },
    });
    if (existing) throw new ConflictError(`Cette caisse est déjà clôturée aujourd'hui (${existing.number}).`);

    const number = await nextDocumentNumber(tx, 'CashClosing', 'CL', LOCK_KEYS.cashClosing);
    const created = await tx.cashClosing.create({
      data: {
        number, accountId, businessDate: toDbDate(today),
        periodStart: await previousCutoff(tx, accountId),
      },
    });
    return created.id;
  });
  return get(id, actor);
}

// Enregistre le montant compté : fixe l'instant d'arrêt et la date de journée.
export async function count(id: string, countedBalance: number, actor: Actor) {
  await prisma.$transaction(async (tx) => {
    await lockForTransaction(tx, LOCK_KEYS.cashClosing);
    const closing = await lockClosing(tx, id);
    await assertCanViewCashAccount(actor.role, closing.accountId);
    if (closing.status !== 'DRAFT') {
      throw new ConflictError(`La clôture ${closing.number} est déjà soumise : un responsable doit demander un recomptage.`);
    }
    const cutoffAt = new Date();
    const periodStart = await previousCutoff(tx, closing.accountId);
    if (periodStart && cutoffAt <= periodStart) throw new ConflictError('L\'arrêt doit être postérieur à la clôture précédente.');

    const businessDate = businessDateOf(cutoffAt);
    if (businessDate !== fromDbDate(closing.businessDate)) {
      const clash = await tx.cashClosing.findUnique({
        where: { accountId_businessDate: { accountId: closing.accountId, businessDate: toDbDate(businessDate) } },
        select: { id: true, number: true },
      });
      if (clash && clash.id !== id) throw new ConflictError(`Une clôture existe déjà pour cette journée (${clash.number}).`);
    }

    await tx.cashClosing.update({
      where: { id },
      data:  { countedBalance, cutoffAt, periodStart, businessDate: toDbDate(businessDate), countedById: actor.id },
    });
  });
  return get(id, actor);
}

export async function submit(id: string, comment: string | undefined, actor: Actor) {
  await prisma.$transaction(async (tx) => {
    const closing = await lockClosing(tx, id);
    await assertCanViewCashAccount(actor.role, closing.accountId);
    if (closing.status !== 'DRAFT') throw new ConflictError(`La clôture ${closing.number} est déjà soumise.`);
    if (closing.countedBalance == null || !closing.cutoffAt) throw new ConflictError('Saisissez d\'abord le montant compté.');

    const opening = await balanceAt(tx, closing.accountId, closing.periodStart);
    const { expectedBalance } = summarize(opening, await periodMovements(tx, closing.accountId, closing.periodStart, closing.cutoffAt));
    const difference = closing.countedBalance - expectedBalance;
    const text = comment?.trim() || null;
    if (difference !== 0 && !text) {
      throw new ConflictError('Un commentaire est obligatoire quand le montant compté diffère du théorique.');
    }
    await tx.cashClosing.update({ where: { id }, data: { status: 'SUBMITTED', comment: text } });
  });
  return get(id, actor);
}

export async function recount(id: string, actor: Actor) {
  await prisma.$transaction(async (tx) => {
    const closing = await lockClosing(tx, id);
    if (closing.status !== 'SUBMITTED') throw new ConflictError(`La clôture ${closing.number} n'est pas en attente de validation.`);
    await tx.cashClosing.update({
      where: { id },
      data:  { status: 'DRAFT', countedBalance: null, cutoffAt: null, countedById: null },
    });
  });
  return get(id, actor);
}

// Fige les montants et passe l'écart en comptabilité (658000 manquant / 758000 excédent).
export async function validate(id: string, actor: Actor) {
  await prisma.$transaction(async (tx) => {
    await lockForTransaction(tx, LOCK_KEYS.cashClosing);
    const closing = await lockClosing(tx, id);
    if (closing.status === 'VALIDATED') throw new ConflictError(`La clôture ${closing.number} est déjà validée.`);
    if (closing.status !== 'SUBMITTED' || closing.countedBalance == null || !closing.cutoffAt) {
      throw new ConflictError(`La clôture ${closing.number} doit être comptée et soumise avant validation.`);
    }
    const periodStart = await previousCutoff(tx, closing.accountId, id);
    if (periodStart && closing.cutoffAt <= periodStart) {
      throw new ConflictError('Une clôture plus récente de cette caisse est déjà validée : demandez un recomptage.');
    }

    const opening = await balanceAt(tx, closing.accountId, periodStart);
    const summary = summarize(opening, await periodMovements(tx, closing.accountId, periodStart, closing.cutoffAt));
    const difference = closing.countedBalance - summary.expectedBalance;

    let adjustmentEntryId: string | null = null;
    if (difference !== 0) {
      const amount = Math.abs(difference);
      const entry = await ledgerService.postEntry({
        source:     'CASH_ADJUSTMENT',
        date:       closing.cutoffAt,
        postedById: actor.id,
        memo:       `Écart de clôture ${closing.number} — ${closing.account.name}`,
        lines: difference < 0
          ? [{ accountCode: SHORTAGE_ACCOUNT, debit: amount }, { accountId: closing.accountId, credit: amount }]
          : [{ accountId: closing.accountId, debit: amount }, { accountCode: SURPLUS_ACCOUNT, credit: amount }],
      }, tx);
      adjustmentEntryId = entry.id;
    }

    await tx.cashClosing.update({
      where: { id },
      data: {
        status: 'VALIDATED', periodStart,
        openingBalance: summary.openingBalance, totalIn: summary.totalIn, totalOut: summary.totalOut,
        expectedBalance: summary.expectedBalance, difference,
        validatedById: actor.id, validatedAt: new Date(), adjustmentEntryId,
      },
    });
  });
  return get(id, actor);
}

// ─── Lecture ─────────────────────────────────────────────────────

const closingInclude = {
  account:       { select: { id: true, code: true, name: true } },
  countedBy:     { select: { id: true, name: true } },
  validatedBy:   { select: { id: true, name: true } },
  declaredLines: { orderBy: { id: 'asc' } },
} satisfies Prisma.CashClosingInclude;

type ClosingRow = Prisma.CashClosingGetPayload<{ include: typeof closingInclude }>;

// Comptage à l'aveugle : avant d'avoir compté, seuls les rôles autorisés voient le théorique.
async function canSeeFigures(closing: ClosingRow, role: string) {
  if (closing.source === 'IMPORT' || closing.status === 'VALIDATED' || closing.cutoffAt) return true;
  return roleHasPermission(role, 'cash.view_expected_before_count');
}

async function present(closing: ClosingRow, role: string, withMovements: boolean) {
  const base = {
    id: closing.id, number: closing.number, source: closing.source, status: closing.status,
    account: closing.account, businessDate: fromDbDate(closing.businessDate),
    periodStart: closing.periodStart, cutoffAt: closing.cutoffAt,
    countedBalance: closing.countedBalance, comment: closing.comment,
    countedBy: closing.countedBy, validatedBy: closing.validatedBy, validatedAt: closing.validatedAt,
    adjustmentEntryId: closing.adjustmentEntryId,
    importWarnings: closing.importWarnings,
    declaredLines: closing.declaredLines.map(l => ({ id: l.id, direction: l.direction, kind: l.kind, label: l.label, amount: l.amount, rooms: l.rooms })),
  };
  const hidden = { figuresHidden: true as const, openingBalance: null, totalIn: null, totalOut: null, expectedBalance: null, difference: null, drift: null, groups: [], movements: [] };

  if (closing.source === 'IMPORT') {
    return {
      ...base, figuresHidden: false, drift: null, groups: [], movements: [],
      openingBalance: closing.openingBalance, totalIn: closing.totalIn, totalOut: closing.totalOut,
      expectedBalance: closing.expectedBalance, difference: closing.difference,
    };
  }
  if (!(await canSeeFigures(closing, role))) return { ...base, ...hidden };

  if (closing.status === 'VALIDATED') {
    // Montants figés ; on signale une écriture datée a posteriori dans la période (« dérive »).
    const lines = await periodMovements(prisma, closing.account.id, closing.periodStart, closing.cutoffAt!, closing.adjustmentEntryId);
    const live = summarize(await balanceAt(prisma, closing.account.id, closing.periodStart), lines);
    const drift = live.expectedBalance - closing.expectedBalance!;
    return {
      ...base, figuresHidden: false,
      openingBalance: closing.openingBalance, totalIn: closing.totalIn, totalOut: closing.totalOut,
      expectedBalance: closing.expectedBalance, difference: closing.difference,
      drift: drift === 0 ? null : drift,
      groups: withMovements ? live.groups : [], movements: withMovements ? live.movements : [],
    };
  }

  const periodStart = await previousCutoff(prisma, closing.account.id);
  const until = closing.cutoffAt ?? new Date();
  const live = summarize(await balanceAt(prisma, closing.account.id, periodStart), await periodMovements(prisma, closing.account.id, periodStart, until));
  return {
    ...base, figuresHidden: false,
    openingBalance: live.openingBalance, totalIn: live.totalIn, totalOut: live.totalOut,
    expectedBalance: live.expectedBalance,
    difference: closing.countedBalance != null ? closing.countedBalance - live.expectedBalance : null,
    drift: null,
    groups: withMovements ? live.groups : [], movements: withMovements ? live.movements : [],
  };
}

export async function get(id: string, actor: Actor) {
  const closing = await prisma.cashClosing.findUnique({ where: { id }, include: closingInclude });
  if (!closing) throw new NotFoundError('Clôture de caisse');
  await assertCanViewCashAccount(actor.role, closing.accountId);
  if (closing.source === 'IMPORT' && !(await roleHasPermission(actor.role, 'cash.view_reports'))) {
    throw new ForbiddenError('L\'historique importé est réservé aux rôles ayant accès aux rapports de caisse.');
  }
  return present(closing, actor.role, true);
}

// Rapport journalier : une ligne par caisse d'espèces visible. Sans `cash.view_reports`, seule
// la journée du jour est consultable.
export async function dailyReport(date: string | undefined, actor: Actor) {
  const canReport = await roleHasPermission(actor.role, 'cash.view_reports');
  const today = businessDateOf(new Date());
  const day = canReport && date ? date : today;

  const visible = await cashAccountVisibilityFilter(actor.role);
  const accounts = (await prisma.ledgerAccount.findMany({
    where:   { isCashAccount: true, isActive: true, allowedMethods: { has: 'CASH' } },
    orderBy: { code: 'asc' },
    select:  { id: true, code: true, name: true },
  })).filter(a => visible(a.id));

  const closings = await prisma.cashClosing.findMany({
    where:   { accountId: { in: accounts.map(a => a.id) }, businessDate: toDbDate(day) },
    include: closingInclude,
  });
  const byAccount = new Map(closings.map(c => [c.accountId, c]));
  // Clôture en cours ouverte un jour précédent (non comptée) : on la propose aussi aujourd'hui.
  const pending = day === today ? await prisma.cashClosing.findMany({
    where:   { accountId: { in: accounts.map(a => a.id) }, source: 'APP', status: { in: ['DRAFT', 'SUBMITTED'] } },
    include: closingInclude,
  }) : [];
  for (const p of pending) if (!byAccount.has(p.accountId)) byAccount.set(p.accountId, p);

  const { end } = businessDayBounds(day);
  const rows = await Promise.all(accounts.map(async (account) => {
    const closing = byAccount.get(account.id);
    if (closing) {
      if (closing.source === 'IMPORT' && !canReport) return { account, closing: null, endOfDayBalance: null };
      return { account, closing: await present(closing, actor.role, false), endOfDayBalance: null };
    }
    // Caisse non clôturée : solde du grand livre à la fin de la journée (ou maintenant pour aujourd'hui).
    const endOfDayBalance = canReport ? await balanceBefore(prisma, account.id, day === today ? new Date() : end) : null;
    return { account, closing: null, endOfDayBalance };
  }));

  return { date: day, today, canViewReports: canReport, rows };
}

// ─── Reprise de l'historique (rapports Messenger) ────────────────

export type DeclaredLineInput = { direction: 'RECEIPT' | 'EXPENSE' | 'HANDOVER'; kind: string; label: string; amount: number | null; rooms: string[] };

export type ImportedClosingInput = {
  accountCode:     string;
  businessDate:    string;   // AAAA-MM-JJ
  openingBalance:  number | null;
  totalIn:         number;
  totalOut:        number;
  expectedBalance: number | null;
  countedBalance:  number | null;
  difference:      number | null;
  comment:         string | null;
  warnings:        string[];
  lines:           DeclaredLineInput[];
};

// Remplace toutes les clôtures IMPORT des caisses concernées. Aucune écriture comptable ; une
// journée déjà clôturée dans l'application est conservée telle quelle (et l'import l'ignore).
export async function importDeclared(items: ImportedClosingInput[]) {
  const codes = [...new Set(items.map(i => i.accountCode))];
  const accounts = await prisma.ledgerAccount.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } });
  const idByCode = new Map(accounts.map(a => [a.code, a.id]));
  for (const code of codes) if (!idByCode.has(code)) throw new NotFoundError(`Compte de trésorerie "${code}"`);

  return prisma.$transaction(async (tx) => {
    await lockForTransaction(tx, LOCK_KEYS.cashClosing);
    const removed = await tx.cashClosing.deleteMany({ where: { source: 'IMPORT', accountId: { in: [...idByCode.values()] } } });
    const appDays = await tx.cashClosing.findMany({
      where:  { source: 'APP', accountId: { in: [...idByCode.values()] } },
      select: { accountId: true, businessDate: true },
    });
    const taken = new Set(appDays.map(d => `${d.accountId}|${fromDbDate(d.businessDate)}`));

    let created = 0;
    const skipped: string[] = [];
    for (const item of items) {
      const accountId = idByCode.get(item.accountCode)!;
      if (taken.has(`${accountId}|${item.businessDate}`)) { skipped.push(`${item.businessDate} ${item.accountCode}`); continue; }
      await tx.cashClosing.create({
        data: {
          number: `HIST-${item.businessDate}-${item.accountCode}`,
          accountId, businessDate: toDbDate(item.businessDate),
          source: 'IMPORT', status: 'VALIDATED',
          openingBalance: item.openingBalance, totalIn: item.totalIn, totalOut: item.totalOut,
          expectedBalance: item.expectedBalance, countedBalance: item.countedBalance, difference: item.difference,
          comment: item.comment, importWarnings: item.warnings,
          declaredLines: { create: item.lines.map(l => ({ ...l })) },
        },
      });
      created += 1;
    }
    return { removed: removed.count, created, skipped };
  }, { timeout: 60_000 });
}
