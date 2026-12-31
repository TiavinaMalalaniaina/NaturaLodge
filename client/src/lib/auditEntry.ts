import type { TFunction } from 'i18next';
import type { AuditLogEntry, AuditTargetType } from '../api/auditLogs';
import { formatCurrency, formatDate } from './format';

export interface AuditFact { key: string; label: string; value: string; main: boolean }

type Raw = Record<string, unknown>;
type Render = (value: unknown, ctx: { entry: AuditLogEntry; t: TFunction; source: Raw }) => string | undefined;

const text:  Render = v => typeof v === 'string' ? v.trim() || undefined : typeof v === 'number' ? String(v) : undefined;
const money: Render = v => typeof v === 'number' ? formatCurrency(v) : undefined;
const date:  Render = v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? formatDate(v) : undefined;
const percent: Render = v => typeof v === 'number' ? `${v} %` : undefined;
const yesNo: Render = (v, { t }) => typeof v === 'boolean' ? t(`auditLog.values.${v ? 'yes' : 'no'}`) : undefined;
const list = (items: (string | undefined)[]) => items.filter(Boolean).join(', ') || undefined;
const asArray = (v: unknown) => Array.isArray(v) ? v as unknown[] : [];
const asRaw = (v: unknown): Raw => v && typeof v === 'object' ? v as Raw : {};

// La cible est déjà dans le titre : inutile de la répéter parmi les détails.
const ref:  Render = (v, { entry }) => typeof v === 'string' && v !== entry.target?.id ? entry.labels[v] : undefined;
const refs: Render = (v, { entry }) => list(asArray(v).map(id => entry.labels[String(id)]));
const refsIn = (key: string): Render => (v, { entry }) => list(asArray(v).map(row => entry.labels[String(asRaw(row)[key])]));

const method: Render = (v, { t }) => typeof v === 'string' ? t(`invoice.method_${v.toLowerCase()}`) : undefined;

const STATUS_KEYS: Record<string, Record<string, string>> = {
  bookings: { CONFIRMED: 'status.confirmed', AWAITING: 'status.awaiting', CHECKED_IN: 'status.checkedIn', CHECKED_OUT: 'status.checkedOut', CANCELLED: 'status.cancelled' },
  rooms:    { AVAILABLE: 'status.available', OCCUPIED: 'status.occupied', MAINTENANCE: 'status.maintenance', RESERVED: 'status.reserved' },
  staff:    { ACTIVE: 'staff.status.active', ON_LEAVE: 'staff.status.onLeave', INACTIVE: 'staff.status.inactive' },
};
// Ces changements de statut portent déjà le nom de l'action (« Arrivée du client »).
const NAMED_BY_ACTION = /^booking_(check_in|check_out|cancel|confirm|await)$|^staff_(deactivate|activate|on_leave)$/;

const status: Render = (v, { entry, t }) => {
  if (typeof v !== 'string' || (entry.action && NAMED_BY_ACTION.test(entry.action))) return undefined;
  const key = STATUS_KEYS[entry.resourceType ?? '']?.[v];
  if (key) return t(key);
  const words = v.replace(/_/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const requestedRooms: Render = (v, { entry }) => list(asArray(v).map(row => {
  const { roomTypeId, quantity } = asRaw(row);
  const name = entry.labels[String(roomTypeId)];
  return name && `${quantity} × ${name}`;
}));

interface Field { from: string; label: string; render: Render; main?: boolean }
const field = (from: string, label: string, render: Render, main = false): Field => ({ from, label, render, main });

// L'ordre est celui de l'affichage ; `main` : visible sans déplier la ligne.
const FIELDS: Field[] = [
  field('amount', 'amount', money, true),
  field('value', 'discount', (v, ctx) => ctx.source.mode === 'percent' ? percent(v, ctx) : money(v, ctx), true),
  field('paymentId', 'payment', ref, true),
  field('method', 'method', method, true),
  field('countedBalance', 'countedBalance', money, true),
  field('fromAccountId', 'from', ref, true),
  field('toAccountId', 'to', ref, true),
  field('guestId', 'guest', ref, true),
  field('oldRoomId', 'oldRoom', ref, true),
  field('newRoomId', 'newRoom', ref, true),
  field('rooms', 'rooms', refsIn('roomId'), true),
  field('roomIds', 'rooms', refs, true),
  field('roomId', 'room', ref, true),
  field('extraId', 'extra', ref, true),
  field('invoiceItemId', 'invoiceItem', ref, true),
  field('arrival', 'arrival', date, true),
  field('departure', 'departure', date, true),
  field('permissionId', 'permission', ref, true),
  field('quantity', 'quantity', text, true),
  field('status', 'status', status, true),
  field('roleId', 'role', ref, true),
  field('reason', 'reason', text, true),
  field('comment', 'comment', text, true),
  field('content', 'note', text, true),
  field('bookingNoteId', 'note', ref, true),
  field('guestNoteId', 'note', ref, true),
  field('ids', 'titles', refs, true),
  field('titles', 'titles', v => list(asArray(v).map(String)), true),
  field('title', 'title', text, true),
  field('assignment', 'assignment', (v, { entry, t }) => v === null ? t('common.unassigned') : entry.labels[String(asRaw(v).id)], true),
  field('username', 'username', text, true),
  field('defaultTaxRate', 'taxRate', percent, true),
  field('month', 'month', text, true),
  field('targetRate', 'targetRate', v => typeof v === 'number' ? `${Math.round(v * 100)} %` : undefined, true),
  field('name', 'name', text, true),
  field('label', 'label', text, true),
  field('description', 'description', text, true),
  field('variants', 'variants', v => list(asArray(v).map(row => text(asRaw(row).name, {} as never))), true),
  field('categoryId', 'category', ref, true),
  field('number', 'number', text, true),
  field('price', 'price', money, true),
  field('rate', 'rate', money, true),
  field('rateOverride', 'rate', money, true),
  field('unitPrice', 'unitPrice', money, true),
  field('taxAmount', 'taxAmount', money, true),
  field('isActive', 'isActive', yesNo, true),
  field('refundRatePercent', 'refundRate', percent, true),
  field('totalAmount', 'total', money),
  field('roomRate', 'roomRate', money),
  field('fee', 'fee', money),
  field('accountId', 'account', ref),
  field('paidFromId', 'paidFrom', ref),
  field('reference', 'reference', text),
  field('incurredAt', 'date', date),
  field('bookingId', 'booking', ref),
  field('expenseId', 'expense', ref),
  field('itemId', 'item', ref),
  field('unitCost', 'unitCost', money),
  field('initialQuantity', 'quantity', text),
  field('minStock', 'minStock', text),
  field('unit', 'unit', text),
  field('lines', 'countedItems', (v, { entry }) => entry.resourceType === 'inventory' ? String(asArray(v).length) : undefined),
  field('lines', 'rooms', requestedRooms),
  field('guests', 'guests', text),
  field('hours', 'hours', text),
  field('paymentInstructions', 'paymentInstructions', text),
  field('priority', 'priority', (v, { t }) => typeof v === 'string' ? t(`auditLog.values.${v.toLowerCase()}`) : undefined),
  field('dueDate', 'dueDate', date),
  field('dueTime', 'dueTime', text),
  field('email', 'email', text),
  field('phone', 'phone', text),
  field('address', 'address', text),
  field('city', 'city', text),
  field('country', 'country', text),
  field('preferences', 'preferences', v => list(asArray(v).map(String))),
  field('code', 'code', text),
  field('type', 'accountType', (v, { entry, t }) => entry.resourceType === 'ledger' && typeof v === 'string' ? t(`accounts.type_${v.toLowerCase()}`) : undefined),
  field('isCashAccount', 'isCashAccount', yesNo),
  field('allowedMethods', 'allowedMethods', (v, ctx) => list(asArray(v).map(m => method(m, ctx)))),
  field('grants', 'accounts', refsIn('accountId')),
  field('pricing', 'pricing', (v, { t }) => t(v === 'PER_NIGHT' ? 'extras.perNight' : 'extras.oneTime')),
  field('roomTypeId', 'roomType', ref),
  field('featureIds', 'features', refs),
  field('capacity', 'capacity', text),
  field('area', 'area', text),
  field('bedType', 'bedType', text),
  field('view', 'view', text),
  field('taxRate', 'taxRate', percent),
  field('notes', 'notes', text),
];

// Le nom de la cible les contient souvent déjà (« FAC-12 · Rakoto »).
const IN_TARGET_NAME = new Set(['guestId', 'name']);

/** Ce que la requête contenait, en clair : libellé traduit et valeur lisible, sans identifiant technique. */
export function auditFacts(entry: AuditLogEntry, t: TFunction): AuditFact[] {
  const source: Raw = { ...asRaw(entry.body), ...entry.params };
  return FIELDS.flatMap(({ from, label, render, main }) => {
    if (!(from in source)) return [];
    const raw = source[from];
    // `null` efface la valeur ; seul le formulaire d'attribution lui donne un autre sens.
    const value = raw === null && from !== 'assignment' ? t('auditLog.values.none') : render(raw, { entry, t, source });
    const inTitle = value === entry.target?.label || (IN_TARGET_NAME.has(from) && !!entry.target?.label?.includes(value ?? ''));
    if (!value || inTitle) return [];
    return [{ key: `${from}-${label}`, label: t(`auditLog.fields.${label}`), value, main: !!main && raw !== null }];
  });
}

export function auditTitle(entry: AuditLogEntry, t: TFunction): string {
  return entry.action ? t(`auditLog.actions.${entry.action}`) : t(`auditLog.fallback.${entry.method}`);
}

export function auditAuthor(entry: AuditLogEntry, t: TFunction): string {
  if (entry.user) return entry.user.name;
  if (entry.path.startsWith('/api/public/')) return t('auditLog.website');
  return t(entry.path.startsWith('/api/auth/') ? 'auditLog.notSignedIn' : 'auditLog.unknownAuthor');
}

const REFUSALS: Record<number, string> = {
  400: 'invalid', 401: 'signedOut', 403: 'forbidden', 404: 'notFound', 409: 'conflict', 422: 'invalid', 429: 'tooMany',
};

/** Pourquoi l'action n'a pas abouti ; null si elle a réussi. */
export function auditRefusal(entry: AuditLogEntry, t: TFunction): string | null {
  if (entry.statusCode < 400) return null;
  if (entry.statusCode >= 500) return t('auditLog.refusals.failure');
  return entry.error ?? t(`auditLog.refusals.${REFUSALS[entry.statusCode] ?? 'other'}`);
}

const TARGET_PAGES: Partial<Record<AuditTargetType, string>> = {
  booking: '/reservations', invoice: '/invoices/document', guest: '/guests', room: '/rooms', user: '/staff',
  task: '/tasks', taskTemplate: '/tasks/recurring', cashClosing: '/treasury/closings', inventoryCount: '/inventory/counts',
};

/** Page de l'élément concerné, s'il existe encore et a une page. */
export function auditTargetPath(entry: AuditLogEntry): string | null {
  const { target } = entry;
  const page = target?.exists ? TARGET_PAGES[target.type] : undefined;
  return page ? `${page}/${target!.id}` : null;
}
