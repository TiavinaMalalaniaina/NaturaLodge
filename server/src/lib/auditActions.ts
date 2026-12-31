// Traduit une requête journalisée en action compréhensible. Calculé à la lecture : les lignes
// enregistrées avant l'ajout d'une règle en profitent aussi. Toute nouvelle route qui modifie des
// données doit avoir sa règle ici et son libellé `auditLog.actions.*` dans les trois langues
// (tests/auditLogs/auditActions.test.ts le vérifie).

export type AuditRefType =
  | 'booking' | 'bookingNote' | 'invoice' | 'invoiceItem' | 'payment' | 'guest' | 'guestNote'
  | 'room' | 'roomType' | 'roomFeature' | 'extra' | 'user' | 'role' | 'permission' | 'task' | 'taskTemplate'
  | 'account' | 'expense' | 'expenseCategory' | 'inventoryItem' | 'inventoryCategory'
  | 'inventoryCount' | 'cashClosing' | 'websiteRequest';

export interface AuditRef { type: AuditRefType; id: string }

type Body = Record<string, unknown>;

interface Rule {
  method:  string;
  pattern: string[];
  key:     string;
  /** Ce sur quoi porte l'action : l'`:id` du chemin, sinon l'élément créé, sinon `targetKey` du corps. */
  target?:    AuditRefType;
  targetKey?: string;
  /** Précise l'action selon ce qui a été demandé ; undefined garde `key`. */
  variant?: (body: Body) => string | undefined;
  variants?: string[];
}

type RuleExtras = Pick<Rule, 'targetKey' | 'variant' | 'variants'>;

const rule = (route: string, key: string, target?: AuditRefType, extras: RuleExtras = {}): Rule => {
  const [method, path] = route.split(' ');
  return { method, pattern: path.split('/').filter(Boolean), key, target, ...extras };
};

const byValue = (field: string, map: Record<string, string>): RuleExtras => ({
  variant:  body => map[String(body[field])],
  variants: Object.values(map),
});

// L'ordre compte : une route fixe (`/tasks/complete`) passe avant sa voisine à paramètre.
const RULES: Rule[] = [
  rule('POST /auth/login',             'auth_login'),
  rule('PATCH /auth/me',               'auth_update_account'),
  rule('POST /auth/me/password',       'auth_change_password'),
  rule('PATCH /auth/reset-password',   'auth_reset_password'),

  rule('POST /bookings',               'booking_create', 'booking'),
  rule('PATCH /bookings/:id/status',   'booking_status', 'booking', byValue('status', {
    CHECKED_IN: 'booking_check_in', CHECKED_OUT: 'booking_check_out', CANCELLED: 'booking_cancel',
    CONFIRMED: 'booking_confirm', AWAITING: 'booking_await',
  })),
  rule('PATCH /bookings/:id/close',    'booking_close', 'booking'),
  rule('PATCH /bookings/:id/reassign', 'booking_reassign', 'booking'),
  rule('POST /bookings/:id/rooms',     'booking_room_add', 'booking'),
  rule('DELETE /bookings/:id/rooms/:roomId', 'booking_room_remove', 'booking'),
  rule('POST /bookings/:id/rooms/:roomId/extras', 'booking_extra_add', 'booking'),
  rule('PATCH /bookings/:id/rooms/:roomId/extras/:extraId', 'booking_extra_update', 'booking'),
  rule('DELETE /bookings/:id/rooms/:roomId/extras/:extraId', 'booking_extra_remove', 'booking'),
  rule('DELETE /bookings/:id',         'booking_delete', 'booking'),
  rule('POST /bookings/:id/notes',     'booking_note_add', 'booking'),
  rule('DELETE /bookings/:id/notes/:bookingNoteId', 'booking_note_delete', 'booking'),

  rule('POST /invoices/generate',      'invoice_generate', 'invoice'),
  rule('POST /invoices/deposit',       'invoice_deposit', 'invoice'),
  rule('POST /invoices/:id/validate',  'invoice_validate', 'invoice'),
  rule('PATCH /invoices/:id',          'invoice_update', 'invoice'),
  rule('POST /invoices/:id/cancel',    'invoice_cancel', 'invoice'),
  rule('DELETE /invoices/:id',         'invoice_delete', 'invoice'),
  rule('POST /invoices/:id/items',     'invoice_item_add', 'invoice'),
  rule('PATCH /invoices/:id/items/:invoiceItemId',  'invoice_item_update', 'invoice'),
  rule('DELETE /invoices/:id/items/:invoiceItemId', 'invoice_item_delete', 'invoice'),
  rule('POST /invoices/:id/discounts', 'invoice_discount', 'invoice'),
  rule('POST /invoices/:id/payments',  'payment_record', 'invoice'),
  rule('DELETE /invoices/:id/payments/:paymentId', 'payment_void', 'invoice'),
  rule('POST /invoices/:id/refunds',   'payment_refund', 'invoice'),
  rule('POST /invoices/:id/deposits/transfer', 'invoice_deposits_transfer', 'invoice'),

  rule('POST /guests',                 'guest_create', 'guest'),
  rule('PATCH /guests/:id',            'guest_update', 'guest'),
  rule('DELETE /guests/:id',           'guest_delete', 'guest'),
  rule('POST /guests/:id/notes',       'guest_note_add', 'guest'),
  rule('DELETE /guests/:id/notes/:guestNoteId', 'guest_note_delete', 'guest'),

  rule('POST /rooms/features',         'room_feature_create', 'roomFeature'),
  rule('DELETE /rooms/features/:id',   'room_feature_delete', 'roomFeature'),
  rule('PUT /rooms/:id/cleaning',      'room_cleaning', 'room', byValue('status', { DIRTY: 'room_cleaning_request', CLEAN: 'room_cleaning_done' })),
  rule('POST /rooms',                  'room_create', 'room'),
  rule('PATCH /rooms/:id',             'room_update', 'room'),
  rule('DELETE /rooms/:id',            'room_delete', 'room'),
  rule('POST /room-types',             'room_type_create', 'roomType'),
  rule('PATCH /room-types/:id',        'room_type_update', 'roomType'),
  rule('DELETE /room-types/:id',       'room_type_delete', 'roomType'),
  rule('POST /extras',                 'extra_create', 'extra'),
  rule('PATCH /extras/:id',            'extra_update', 'extra'),
  rule('DELETE /extras/:id',           'extra_delete', 'extra'),

  rule('POST /expenses/categories',      'expense_category_create', 'expenseCategory'),
  rule('PATCH /expenses/categories/:id', 'expense_category_update', 'expenseCategory'),
  rule('POST /expenses',                 'expense_create', 'expense'),
  rule('POST /expenses/:id/void',         'expense_void', 'expense'),
  rule('POST /ledger/accounts',          'account_create', 'account'),
  rule('PATCH /ledger/accounts/:id',     'account_update', 'account'),
  rule('POST /ledger/transfer',          'ledger_transfer'),
  rule('POST /ledger/contributions',     'ledger_contribution'),
  rule('PUT /ledger/access/:id',         'ledger_access', 'role'),

  rule('POST /cash-closings',              'cash_closing_open', 'cashClosing'),
  rule('PUT /cash-closings/:id/count',     'cash_closing_count', 'cashClosing'),
  rule('POST /cash-closings/:id/submit',   'cash_closing_submit', 'cashClosing'),
  rule('POST /cash-closings/:id/recount',  'cash_closing_recount', 'cashClosing'),
  rule('POST /cash-closings/:id/validate', 'cash_closing_validate', 'cashClosing'),

  rule('POST /inventory/categories',      'inventory_category_create', 'inventoryCategory'),
  rule('PATCH /inventory/categories/:id', 'inventory_category_update', 'inventoryCategory'),
  rule('POST /inventory/items',           'inventory_item_create', 'inventoryItem'),
  rule('PATCH /inventory/items/:id',      'inventory_item_update', 'inventoryItem'),
  rule('POST /inventory/items/:id/variants', 'inventory_variants_add', 'inventoryItem'),
  rule('POST /inventory/movements',       'inventory_movement', 'inventoryItem', { targetKey: 'itemId', ...byValue('type', {
    PURCHASE: 'inventory_purchase', CONSUMPTION: 'inventory_consumption', BREAKAGE: 'inventory_breakage',
    LOSS: 'inventory_loss', DISPOSAL: 'inventory_disposal',
  }) }),
  rule('POST /inventory/counts',              'inventory_count_open', 'inventoryCount'),
  rule('PATCH /inventory/counts/:id/lines',   'inventory_count_record', 'inventoryCount'),
  rule('POST /inventory/counts/:id/validate', 'inventory_count_validate', 'inventoryCount'),
  rule('POST /inventory/counts/:id/cancel',   'inventory_count_cancel', 'inventoryCount'),

  rule('POST /tasks',              'task_create', 'task'),
  rule('POST /tasks/batch',        'task_create_many'),
  rule('POST /tasks/assign',       'task_assign_many'),
  rule('POST /tasks/complete',     'task_complete_many'),
  rule('PATCH /tasks/:id',         'task_update', 'task'),
  rule('POST /tasks/:id/start',    'task_start', 'task'),
  rule('POST /tasks/:id/claim',    'task_claim', 'task'),
  rule('POST /tasks/:id/release',  'task_release', 'task'),
  rule('POST /tasks/:id/complete', 'task_complete', 'task'),
  rule('POST /tasks/:id/reopen',   'task_reopen', 'task'),
  rule('POST /tasks/:id/cancel',   'task_cancel', 'task'),
  rule('POST /tasks/:id/comments', 'task_comment', 'task'),
  rule('PUT /tasks/:id/checklist/:checklistItemId', 'task_check_item', 'task', byValue('done', { true: 'task_check_item', false: 'task_uncheck_item' })),

  rule('POST /task-templates',            'task_template_create', 'taskTemplate'),
  rule('PATCH /task-templates/:id',       'task_template_update', 'taskTemplate'),
  rule('POST /task-templates/:id/pause',  'task_template_pause', 'taskTemplate'),
  rule('POST /task-templates/:id/resume', 'task_template_resume', 'taskTemplate'),
  rule('DELETE /task-templates/:id',      'task_template_delete', 'taskTemplate'),

  rule('POST /staff',                     'staff_create', 'user'),
  rule('PATCH /staff/:id',                'staff_update', 'user', {
    // Le formulaire peut envoyer le statut avec d'autres champs : ce n'est alors qu'une modification.
    variant: body => Object.keys(body).length === 1
      ? ({ INACTIVE: 'staff_deactivate', ACTIVE: 'staff_activate', ON_LEAVE: 'staff_on_leave' } as Record<string, string>)[String(body.status)]
      : undefined,
    variants: ['staff_deactivate', 'staff_activate', 'staff_on_leave'],
  }),
  rule('PATCH /staff/:id/password',       'staff_reset_password', 'user'),
  rule('POST /staff/:id/revoke-sessions', 'staff_revoke_sessions', 'user'),
  rule('DELETE /staff/:id',               'staff_delete', 'user'),
  rule('POST /roles',                     'role_create', 'role'),
  rule('PATCH /roles/:id',                'role_update', 'role'),
  rule('PATCH /permissions',              'permission_update', 'role', { targetKey: 'roleId', ...byValue('granted', { true: 'permission_grant', false: 'permission_revoke' }) }),
  rule('PATCH /settings',                 'settings_update'),
  rule('PUT /kpi/occupancy-target',       'kpi_target'),

  rule('POST /website-requests/push/subscribe',   'push_subscribe'),
  rule('POST /website-requests/push/unsubscribe', 'push_unsubscribe'),
  rule('PUT /website-requests/payment-sheet',     'website_payment_sheet'),
  rule('POST /website-requests/:id/approve',      'website_request_approve', 'websiteRequest'),
  rule('POST /website-requests/:id/reject',       'website_request_reject', 'websiteRequest'),
  rule('POST /website-requests/:id/confirm',      'website_request_confirm', 'websiteRequest'),

  rule('POST /public/auth/register',        'public_register'),
  rule('POST /public/auth/verify',          'public_verify'),
  rule('POST /public/auth/login',           'public_login'),
  rule('POST /public/auth/password/forgot', 'public_password_forgot'),
  rule('POST /public/auth/password/reset',  'public_password_reset'),
  rule('POST /public/auth/logout',          'public_logout'),
  rule('POST /public/reservation-requests', 'public_request_create', 'websiteRequest'),
  rule('POST /public/reservation-requests/:id/cancel', 'public_request_cancel', 'websiteRequest'),
  rule('POST /public/reservation-requests/:id/proofs', 'public_proof_add', 'websiteRequest'),
  rule('DELETE /public/reservation-requests/:id/proofs/:proofId', 'public_proof_delete', 'websiteRequest'),
];

export const AUDIT_ACTION_KEYS = [...new Set(RULES.flatMap(r => [r.key, ...(r.variants ?? [])]))];

// Pas de contrôle « cuid » : des rôles, permissions et comptes créés par migration ont d'autres ids.
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 64;

const segmentsOf = (path: string) => path.split('?')[0].replace(/^\/api\//, '').split('/').filter(Boolean);

const findRule = (method: string, segments: string[]) => RULES.find(r => r.method === method
  && r.pattern.length === segments.length
  && r.pattern.every((part, i) => part.startsWith(':') || part === segments[i]));

const PARAM_TYPES: Record<string, AuditRefType> = {
  roomId: 'room', extraId: 'extra', invoiceItemId: 'invoiceItem', paymentId: 'payment',
  bookingNoteId: 'bookingNote', guestNoteId: 'guestNote',
};

const BODY_TYPES: Record<string, AuditRefType> = {
  guestId: 'guest', bookingId: 'booking', roomId: 'room', oldRoomId: 'room', newRoomId: 'room', roomIds: 'room',
  roomTypeId: 'roomType', featureIds: 'roomFeature', extraId: 'extra', roleId: 'role', permissionId: 'permission',
  accountId: 'account', paidFromId: 'account', fromAccountId: 'account', toAccountId: 'account',
  itemId: 'inventoryItem', expenseId: 'expense', ids: 'task',
};

// Le corps vient de l'extérieur : un tableau démesuré ne doit pas devenir une requête démesurée.
const MAX_REFS = 100;

function collectBodyRefs(value: unknown, resourceType: string, found: AuditRef[]): void {
  if (Array.isArray(value)) { value.forEach(v => collectBodyRefs(v, resourceType, found)); return; }
  if (!value || typeof value !== 'object') return;

  const entries = Object.entries(value);
  const { type: kind, id } = value as { type?: unknown; id?: unknown };
  if (isId(id) && (kind === 'user' || kind === 'role')) found.push({ type: kind, id });

  for (const [key, v] of entries) {
    const type = key === 'categoryId'
      ? (resourceType === 'inventory' ? 'inventoryCategory' : 'expenseCategory')
      : BODY_TYPES[key];
    if (type) (Array.isArray(v) ? v : [v]).filter(isId).forEach(refId => found.push({ type, id: refId }));
    else collectBodyRefs(v, resourceType, found);
  }
}

export interface AuditRequest { method: string; path: string; body: unknown; resourceId: string | null }

export interface AuditDescription {
  /** null : aucune règle, le client affiche un libellé générique. */
  action: string | null;
  target: AuditRef | null;
  /** Éléments désignés par le chemin en plus de la cible (la chambre retirée, le paiement annulé…). */
  params: Record<string, string>;
  refs:   AuditRef[];
}

export function describeRequest({ method, path, body, resourceId }: AuditRequest): AuditDescription {
  const segments = segmentsOf(path);
  const matched = findRule(method, segments);
  const fields: Body = body && typeof body === 'object' && !Array.isArray(body) ? body as Body : {};

  const params: Record<string, string> = {};
  let targetId: unknown = matched?.targetKey ? fields[matched.targetKey] : resourceId;
  const refs: AuditRef[] = [];
  matched?.pattern.forEach((part, i) => {
    if (!part.startsWith(':') || !isId(segments[i])) return;
    const name = part.slice(1);
    if (name === 'id') { targetId = segments[i]; return; }
    const type = PARAM_TYPES[name];
    if (!type) return;
    params[name] = segments[i];
    refs.push({ type, id: segments[i] });
  });

  const target = matched?.target && isId(targetId) ? { type: matched.target, id: targetId } : null;
  if (target) refs.unshift(target);
  collectBodyRefs(fields, segments[0] ?? '', refs);

  return {
    action: matched ? matched.variant?.(fields) ?? matched.key : null,
    target,
    params,
    refs: refs.slice(0, MAX_REFS),
  };
}

/** L'action crée-t-elle sa propre cible (id à lire dans la réponse) ? */
export function createsTarget(method: string, path: string): boolean {
  const matched = findRule(method, segmentsOf(path));
  return !!matched?.target && !matched.targetKey && !matched.pattern.includes(':id');
}
