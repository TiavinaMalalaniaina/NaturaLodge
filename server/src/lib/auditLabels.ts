import { prisma } from './prisma';
import type { AuditRef, AuditRefType } from './auditActions';

const MAX_LABEL = 120;
const money = (amount: number) => `${amount.toLocaleString('fr-FR').replace(/\s/g, ' ')} Ar`;
const dash = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

type Loader = (ids: string[]) => Promise<{ id: string; label: string }[]>;

// Les noms sont des données, jamais des mots à traduire : le client les affiche tels quels.
const LOADERS: Record<AuditRefType, Loader> = {
  booking: async ids => (await prisma.booking.findMany({
    where: { id: { in: ids } }, select: { id: true, guest: { select: { name: true } }, rooms: { select: { room: { select: { number: true } } } } },
  })).map(b => ({ id: b.id, label: dash(b.guest.name, b.rooms.length ? `n° ${[...new Set(b.rooms.map(r => r.room.number))].join(', ')}` : null) })),
  invoice: async ids => (await prisma.invoice.findMany({
    where: { id: { in: ids } }, select: { id: true, number: true, guest: { select: { name: true } } },
  })).map(i => ({ id: i.id, label: dash(i.number, i.guest.name) })),
  payment: async ids => (await prisma.payment.findMany({ where: { id: { in: ids } }, select: { id: true, amount: true } }))
    .map(p => ({ id: p.id, label: money(p.amount) })),
  invoiceItem: async ids => (await prisma.invoiceItem.findMany({ where: { id: { in: ids } }, select: { id: true, description: true, total: true } }))
    .map(i => ({ id: i.id, label: dash(i.description, money(i.total)) })),
  inventoryItem: async ids => (await prisma.inventoryItem.findMany({
    where: { id: { in: ids } }, select: { id: true, name: true, parent: { select: { name: true } } },
  })).map(i => ({ id: i.id, label: i.parent ? `${i.parent.name} — ${i.name}` : i.name })),
  cashClosing: async ids => (await prisma.cashClosing.findMany({
    where: { id: { in: ids } }, select: { id: true, number: true, account: { select: { name: true } } },
  })).map(c => ({ id: c.id, label: dash(c.number, c.account.name) })),
  websiteRequest: async ids => (await prisma.websiteRequest.findMany({ where: { id: { in: ids } }, select: { id: true, reference: true, name: true } }))
    .map(r => ({ id: r.id, label: dash(r.reference, r.name) })),

  bookingNote:       async ids => (await prisma.bookingNote.findMany({ where: { id: { in: ids } }, select: { id: true, content: true } })).map(n => ({ id: n.id, label: n.content })),
  guestNote:         async ids => (await prisma.guestNote.findMany({ where: { id: { in: ids } }, select: { id: true, content: true } })).map(n => ({ id: n.id, label: n.content })),
  room:              async ids => (await prisma.room.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } })).map(r => ({ id: r.id, label: r.number })),
  roomFeature:       async ids => (await prisma.roomFeature.findMany({ where: { id: { in: ids } }, select: { id: true, label: true } })),
  inventoryCount:    async ids => (await prisma.inventoryCount.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } })).map(c => ({ id: c.id, label: c.number })),
  permission:        async ids => (await prisma.permission.findMany({ where: { id: { in: ids } }, select: { id: true, description: true } })).map(p => ({ id: p.id, label: p.description })),
  expense:           async ids => (await prisma.expense.findMany({ where: { id: { in: ids } }, select: { id: true, description: true } })).map(e => ({ id: e.id, label: e.description })),
  task:              async ids => (await prisma.task.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } })).map(t => ({ id: t.id, label: t.title })),
  taskTemplate:      async ids => (await prisma.taskTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } })).map(t => ({ id: t.id, label: t.title })),
  guest:             async ids => named(await prisma.guest.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  roomType:          async ids => named(await prisma.roomType.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  extra:             async ids => named(await prisma.extra.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  user:              async ids => named(await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  role:              async ids => named(await prisma.role.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  account:           async ids => named(await prisma.ledgerAccount.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  expenseCategory:   async ids => named(await prisma.expenseCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
  inventoryCategory: async ids => named(await prisma.inventoryCategory.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })),
};

const named = (rows: { id: string; name: string }[]) => rows.map(r => ({ id: r.id, label: r.name }));

/** Noms actuels des éléments cités, une requête par type. Un élément supprimé est absent du résultat. */
export async function loadLabels(refs: AuditRef[]): Promise<Record<string, string>> {
  const idsByType = new Map<AuditRefType, Set<string>>();
  for (const { type, id } of refs) idsByType.set(type, (idsByType.get(type) ?? new Set()).add(id));

  const groups = await Promise.all([...idsByType].map(([type, ids]) => LOADERS[type]([...ids])));
  return Object.fromEntries(groups.flat().filter(r => r.label)
    .map(({ id, label }) => [id, label.length > MAX_LABEL ? `${label.slice(0, MAX_LABEL - 1)}…` : label]));
}
