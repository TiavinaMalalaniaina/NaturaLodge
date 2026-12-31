import { Prisma, TaskEventType } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { roleHasPermission } from '../lib/permissions';
import { businessDateOf, businessDayBounds, fromDbDate, toDbDate } from '../lib/businessDay';
import { OPEN_TASK_STATUSES, isOverdue, overdueWhere } from '../lib/taskDue';
import { getSettings } from './settings.service';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../errors/AppError';
import { CreateTaskInput, CreateTasksInput, TaskAssignment, TaskListQuery, UpdateTaskInput } from '../validation/task.schema';

// Tâches (docs/conception/TACHES_LOT1.md). Seul point qui écrit Task et TaskEvent : chaque action
// verrouille la ligne Task, vérifie portée et état, puis écrit la tâche et un seul événement.

export type TaskAction = 'start' | 'claim' | 'release' | 'complete' | 'reopen' | 'cancel' | 'edit';
const ACTIONS: TaskAction[] = ['start', 'claim', 'release', 'complete', 'reopen', 'cancel', 'edit'];

interface Context { userId: string; roleId: string; canViewAll: boolean; canManage: boolean }

// Le jeton porte le nom du rôle au moment de la connexion : on relit le rôle actuel en base.
async function contextOf(userId: string): Promise<Context> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { roleId: true, role: { select: { name: true } } } });
  if (!user) throw new UnauthorizedError();
  const [canViewAll, canManage] = await Promise.all([
    roleHasPermission(user.role.name, 'tasks.view_all'),
    roleHasPermission(user.role.name, 'tasks.manage'),
  ]);
  return { userId, roleId: user.roleId, canViewAll, canManage };
}

const person = { select: { id: true, name: true } };
const taskInclude = {
  assignee:     { select: { id: true, name: true, status: true } },
  assignedRole: { select: { id: true, name: true } },
  room:         { select: { id: true, number: true } },
  createdBy:    person,
  completedBy:  person,
} satisfies Prisma.TaskInclude;

type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;
type Tx = Prisma.TransactionClient;

const isTeamFree = (task: TaskRow, ctx: Context) => task.assigneeId === null && task.assignedRoleId === ctx.roleId;
const isOwn = (task: TaskRow, ctx: Context) => task.assigneeId === ctx.userId || isTeamFree(task, ctx);
const isOpen = (task: TaskRow) => OPEN_TASK_STATUSES.includes(task.status);

function isAllowed(task: TaskRow, ctx: Context, action: TaskAction): boolean {
  const mine     = task.assigneeId === ctx.userId;
  const teamFree = isTeamFree(task, ctx);
  switch (action) {
    case 'start':    return task.status === 'TODO' && mine;
    case 'claim':    return isOpen(task) && teamFree;
    case 'release':  return isOpen(task) && mine && task.assignedRoleId !== null;
    case 'complete': return isOpen(task) && (mine || teamFree || ctx.canManage);
    case 'edit':
    case 'cancel':   return isOpen(task) && ctx.canManage;
    // L'auteur de la saisie corrige un appui par erreur, le jour même.
    case 'reopen':   return task.status === 'DONE' && (ctx.canManage || (
      task.completedById === ctx.userId && !!task.completedAt && businessDateOf(task.completedAt) === businessDateOf(new Date())));
  }
}

function assertAllowed(task: TaskRow, ctx: Context, action: TaskAction): void {
  if (isAllowed(task, ctx, action)) return;
  if (task.status === 'CANCELLED') throw new ConflictError('Cette tâche a été annulée.');
  if (action === 'reopen') {
    if (task.status !== 'DONE') throw new ConflictError('Seule une tâche terminée peut être rouverte.');
    throw new ForbiddenError('Seul un responsable peut rouvrir cette tâche.');
  }
  if (task.status === 'DONE') throw new ConflictError('Cette tâche est déjà terminée.');
  if (action === 'start' && task.assigneeId === ctx.userId) throw new ConflictError('Cette tâche est déjà commencée.');
  if ((action === 'claim' || action === 'complete') && task.assignee && task.assignedRoleId === ctx.roleId) {
    throw new ConflictError(task.assigneeId === ctx.userId ? 'Vous avez déjà pris cette tâche.' : `Cette tâche a déjà été prise par ${task.assignee.name}.`);
  }
  throw new ForbiddenError();
}

const isVisible = (task: TaskRow, ctx: Context) =>
  ctx.canViewAll || task.assigneeId === ctx.userId || task.assignedRoleId === ctx.roleId || task.createdById === ctx.userId;

function serialize(task: TaskRow, ctx: Context) {
  const { assignee, ...rest } = task;
  return {
    ...rest,
    assignee:  assignee && { id: assignee.id, name: assignee.name, isActive: assignee.status !== 'INACTIVE' },
    dueDate:   task.dueDate && fromDbDate(task.dueDate),
    isOverdue: isOverdue(task),
    actions:   ACTIONS.filter(action => isAllowed(task, ctx, action)),
  };
}

const checklistInclude = { orderBy: { position: 'asc' as const }, select: { id: true, label: true, doneAt: true, doneBy: person } };
const eventsInclude = { orderBy: { createdAt: 'asc' as const }, include: { author: person } };

// Relecture après une action : sans contrôle de portée, l'auteur vient d'agir sur la tâche.
async function detail(id: string, ctx: Context) {
  const task = await prisma.task.findUnique({ where: { id }, include: { ...taskInclude, checklist: checklistInclude, events: eventsInclude } });
  if (!task) throw new NotFoundError('Tâche');
  return serialize(task, ctx) as ReturnType<typeof serialize> & { events: typeof task.events; checklist: typeof task.checklist };
}

// ─── Lecture ─────────────────────────────────────────────────────

const DUE_ORDER: Prisma.TaskOrderByWithRelationInput[] = [
  { dueDate: { sort: 'asc', nulls: 'last' } }, { priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' },
];

export async function listMine(userId: string) {
  const ctx = await contextOf(userId);
  const { start, end } = businessDayBounds(businessDateOf(new Date()));
  const scope = { OR: [{ assigneeId: userId }, { assignedRoleId: ctx.roleId }] };
  const [open, doneToday] = await Promise.all([
    prisma.task.findMany({
      // Une tâche de l'équipe déjà prise par un collègue n'est plus la mienne.
      where: { status: { in: OPEN_TASK_STATUSES }, OR: [{ assigneeId: userId }, { assigneeId: null, assignedRoleId: ctx.roleId }] },
      include: taskInclude, orderBy: DUE_ORDER,
    }),
    prisma.task.findMany({
      where: { status: 'DONE', completedById: userId, completedAt: { gte: start, lt: end }, ...scope },
      include: taskInclude, orderBy: { completedAt: 'desc' },
    }),
  ]);
  return {
    today:     businessDateOf(new Date()),
    open:      open.map(t => serialize(t, ctx)),
    doneToday: doneToday.map(t => serialize(t, ctx)),
  };
}

const STATUS_FILTER: Record<TaskListQuery['status'], Prisma.TaskWhereInput> = {
  open:        { status: { in: OPEN_TASK_STATUSES } },
  todo:        { status: 'TODO' },
  in_progress: { status: 'IN_PROGRESS' },
  done:        { status: 'DONE' },
  cancelled:   { status: 'CANCELLED' },
  all:         {},
};

export async function list(query: TaskListQuery, userId: string) {
  const ctx = await contextOf(userId);
  const { page, limit } = query;
  const where: Prisma.TaskWhereInput = {
    AND: [
      STATUS_FILTER[query.status],
      query.assigneeId ? { assigneeId: query.assigneeId } : {},
      query.roleId     ? { assignedRoleId: query.roleId } : {},
      query.unassigned ? { assigneeId: null, assignedRoleId: null } : {},
      query.priority   ? { priority: query.priority } : {},
      query.roomId     ? { roomId: query.roomId } : {},
      query.search     ? { title: { contains: query.search, mode: 'insensitive' } } : {},
      query.due === 'overdue' ? overdueWhere() : {},
      query.due === 'today'   ? { dueDate: toDbDate(businessDateOf(new Date())) } : {},
    ],
  };
  // Tâches fermées : les plus récentes d'abord, l'échéance n'a plus d'intérêt.
  const closed = query.status === 'done' || query.status === 'cancelled';
  const [tasks, total] = await Promise.all([
    prisma.task.findMany({
      where, include: taskInclude, skip: (page - 1) * limit, take: limit,
      orderBy: closed ? [{ updatedAt: 'desc' }, { id: 'asc' }] : DUE_ORDER,
    }),
    prisma.task.count({ where }),
  ]);
  return {
    today: businessDateOf(new Date()),
    data:  tasks.map(t => serialize(t, ctx)),
    meta:  { total, page, limit, totalPages: Math.ceil(total / limit), hasNextPage: page * limit < total, hasPrevPage: page > 1 },
  };
}

// Personnes et rôles à qui attribuer une tâche. Sans tasks.view, un rôle ne la verrait jamais.
export async function assignees() {
  const [people, roles] = await Promise.all([
    prisma.user.findMany({
      where: { status: { not: 'INACTIVE' } },
      select: { id: true, name: true, role: { select: { name: true } } }, orderBy: { name: 'asc' },
    }),
    prisma.role.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);
  const allowed = new Set<string>();
  for (const role of roles) if (await roleHasPermission(role.name, 'tasks.view')) allowed.add(role.name);
  return {
    people: people.filter(p => allowed.has(p.role.name)).map(p => ({ id: p.id, name: p.name, roleName: p.role.name })),
    roles:  roles.filter(r => allowed.has(r.name)),
  };
}

export async function get(id: string, userId: string) {
  const ctx = await contextOf(userId);
  const task = await prisma.task.findUnique({ where: { id }, include: taskInclude });
  if (!task || !isVisible(task, ctx)) throw new NotFoundError('Tâche');
  return detail(id, ctx);
}

// ─── Écriture ────────────────────────────────────────────────────

async function lockTask(tx: Tx, id: string, ctx: Context): Promise<TaskRow> {
  await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${id} FOR UPDATE`;
  const task = await tx.task.findUnique({ where: { id }, include: taskInclude });
  if (!task || !isVisible(task, ctx)) throw new NotFoundError('Tâche');
  return task;
}

interface EventInput { type: TaskEventType; comment?: string; details?: Prisma.InputJsonValue }

async function perform(
  id: string, userId: string, action: TaskAction,
  change: (task: TaskRow, ctx: Context) => { data: Prisma.TaskUncheckedUpdateInput; event: EventInput },
  before?: (tx: Tx) => Promise<void>,
) {
  const ctx = await contextOf(userId);
  await prisma.$transaction(async (tx) => {
    await before?.(tx);
    const task = await lockTask(tx, id, ctx);
    assertAllowed(task, ctx, action);
    const { data, event } = change(task, ctx);
    await tx.task.update({ where: { id }, data });
    await tx.taskEvent.create({ data: { ...event, taskId: id, authorId: userId } });
  });
  return detail(id, ctx);
}

// Une tâche prise par un membre de l'équipe est, pour la comparaison, attribuée à cette personne.
function isAssignedTo(task: TaskRow, assignment: TaskAssignment | null): boolean {
  if (!assignment) return !task.assigneeId && !task.assignedRoleId;
  return assignment.type === 'user' ? task.assigneeId === assignment.id : !task.assigneeId && task.assignedRoleId === assignment.id;
}

const assigneeName = (task: TaskRow) => task.assignee?.name ?? task.assignedRole?.name ?? null;

export async function resolveAssignment(tx: Tx, assignment: TaskAssignment | null) {
  if (!assignment) return { assigneeId: null, assignedRoleId: null, label: null };
  if (assignment.type === 'user') {
    const user = await tx.user.findUnique({ where: { id: assignment.id }, select: { id: true, name: true, status: true, role: { select: { name: true } } } });
    if (!user || user.status === 'INACTIVE' || !(await roleHasPermission(user.role.name, 'tasks.view'))) {
      throw new BadRequestError('Cette personne ne peut pas recevoir de tâche.');
    }
    return { assigneeId: user.id, assignedRoleId: null, label: user.name };
  }
  const role = await tx.role.findUnique({ where: { id: assignment.id }, select: { id: true, name: true } });
  if (!role || !(await roleHasPermission(role.name, 'tasks.view'))) throw new BadRequestError('Ce rôle ne peut pas recevoir de tâche.');
  return { assigneeId: null, assignedRoleId: role.id, label: role.name };
}

function assertDue(dueDate: string | null, dueTime: string | null, dateChanged: boolean) {
  if (dueTime && !dueDate) throw new BadRequestError('Indiquez une date pour cette heure.');
  if (dateChanged && dueDate && dueDate < businessDateOf(new Date())) throw new BadRequestError('L’échéance ne peut pas être dans le passé.');
}

export async function assertRoom(tx: Tx, roomId: string | null | undefined) {
  if (roomId && !(await tx.room.findUnique({ where: { id: roomId }, select: { id: true } }))) throw new BadRequestError('Chambre introuvable.');
}

// Tout ou rien : une erreur sur les réglages communs ne laisse pas une partie des tâches créées.
export async function createMany({ titles, ...data }: CreateTasksInput, userId: string): Promise<{ ids: string[] }> {
  assertDue(data.dueDate, data.dueTime, true);
  const now = Date.now();
  const ids = await prisma.$transaction(async (tx) => {
    await assertRoom(tx, data.roomId);
    const { label, ...assigned } = await resolveAssignment(tx, data.assignment);
    const tasks = await tx.task.createManyAndReturn({
      data: titles.map((title, index) => ({
        title, description: data.description, priority: data.priority,
        dueDate: data.dueDate ? toDbDate(data.dueDate) : null, dueTime: data.dueTime,
        roomId: data.roomId, createdById: userId, ...assigned,
        // Une milliseconde d'écart : à échéance égale, la liste garde l'ordre de saisie.
        createdAt: new Date(now + index),
      })),
      select: { id: true },
    });
    await tx.taskEvent.createMany({
      data: tasks.map(task => ({ taskId: task.id, type: 'CREATED' as const, authorId: userId, details: { to: label } })),
    });
    return tasks.map(task => task.id);
  });
  return { ids };
}

export async function create({ title, ...data }: CreateTaskInput, userId: string) {
  const { ids: [id] } = await createMany({ ...data, titles: [title] }, userId);
  return detail(id, await contextOf(userId));
}

export async function update(id: string, data: UpdateTaskInput, userId: string) {
  const ctx = await contextOf(userId);
  await prisma.$transaction(async (tx) => {
    const task = await lockTask(tx, id, ctx);
    assertAllowed(task, ctx, 'edit');

    // La tâche porte l'état de propreté de sa chambre : la déplacer rendrait l'ancienne propre.
    if (task.kind === 'CLEANING' && data.roomId !== undefined && data.roomId !== task.roomId) {
      throw new BadRequestError('La chambre d’une tâche de ménage ne peut pas être changée.');
    }

    const before  = { dueDate: task.dueDate ? fromDbDate(task.dueDate) : null, dueTime: task.dueTime };
    const dueDate = data.dueDate !== undefined ? data.dueDate : before.dueDate;
    // Retirer la date retire l'heure avec elle.
    const dueTime = data.dueTime !== undefined ? data.dueTime : (dueDate ? before.dueTime : null);
    assertDue(dueDate, dueTime, dueDate !== before.dueDate);

    const changes: Prisma.TaskUncheckedUpdateInput = {};
    const fields: string[] = [];
    const set = <K extends 'title' | 'description' | 'priority' | 'roomId'>(key: K, value: UpdateTaskInput[K]) => {
      if (value === undefined || value === task[key]) return;
      Object.assign(changes, { [key]: value });
      fields.push(key);
    };
    set('title', data.title); set('description', data.description); set('priority', data.priority); set('roomId', data.roomId);
    if (changes.roomId) await assertRoom(tx, data.roomId);
    if (dueDate !== before.dueDate || dueTime !== before.dueTime) {
      changes.dueDate = dueDate ? toDbDate(dueDate) : null;
      changes.dueTime = dueTime;
      fields.push('due');
    }

    let assignment: { from: string | null; to: string | null } | null = null;
    if (data.assignment !== undefined && !isAssignedTo(task, data.assignment)) {
      const { label, ...assigned } = await resolveAssignment(tx, data.assignment);
      Object.assign(changes, assigned, { status: 'TODO', startedAt: null });
      assignment = { from: assigneeName(task), to: label };
    }

    if (!fields.length && !assignment) return;
    await tx.task.update({ where: { id }, data: changes });
    await tx.taskEvent.create({
      data: { taskId: id, authorId: userId, type: assignment ? 'ASSIGNED' : 'UPDATED', details: { fields, ...assignment } },
    });
  });
  return detail(id, ctx);
}

export const start = (id: string, userId: string) =>
  perform(id, userId, 'start', () => ({ data: { status: 'IN_PROGRESS', startedAt: new Date() }, event: { type: 'STARTED' } }));

export const claim = (id: string, userId: string) =>
  perform(id, userId, 'claim', () => ({ data: { assigneeId: userId, status: 'IN_PROGRESS', startedAt: new Date() }, event: { type: 'CLAIMED' } }));

export const release = (id: string, userId: string) =>
  perform(id, userId, 'release', () => ({ data: { assigneeId: null, status: 'TODO', startedAt: null }, event: { type: 'RELEASED' } }));

// Un membre de l'équipe qui termine une tâche libre l'a faite : elle lui est attribuée. Une
// responsable qui termine à la place d'un employé ne change pas l'attribution.
function completion(task: TaskRow, ctx: Context): Prisma.TaskUncheckedUpdateInput {
  return {
    status: 'DONE', completedAt: new Date(), completedById: ctx.userId,
    ...(isTeamFree(task, ctx) ? { assigneeId: ctx.userId } : {}),
  };
}

// Saisie à la place de quelqu'un : figé dans l'événement, l'attribution pouvant changer ensuite.
const completionDetails = (task: TaskRow, ctx: Context) => ({
  onBehalf: (task.assigneeId ?? task.assignedRoleId) !== null && !isOwn(task, ctx),
});

export const complete = (id: string, comment: string, userId: string) =>
  perform(id, userId, 'complete', (task, ctx) => ({ data: completion(task, ctx), event: { type: 'COMPLETED', comment, details: completionDetails(task, ctx) } }));

// Actions groupées : une tâche fermée entre-temps est ignorée, elle ne bloque pas les autres.
async function lockEligible(tx: Tx, ids: string[], ctx: Context, action: TaskAction): Promise<TaskRow[]> {
  await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Task" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`);
  const tasks = await tx.task.findMany({ where: { id: { in: ids } }, include: taskInclude });
  return tasks.filter(t => isVisible(t, ctx) && isAllowed(t, ctx, action));
}

export async function assignMany(ids: string[], assignment: TaskAssignment | null, userId: string) {
  const ctx = await contextOf(userId);
  const unique = [...new Set(ids)].sort();
  const assigned = await prisma.$transaction(async (tx) => {
    const { label, ...target } = await resolveAssignment(tx, assignment);
    const eligible = await lockEligible(tx, unique, ctx, 'edit');
    // Déjà attribuée à la même personne : rien à changer, et surtout pas son avancement.
    const changed = eligible.filter(t => !isAssignedTo(t, assignment));
    await tx.task.updateMany({ where: { id: { in: changed.map(t => t.id) } }, data: { ...target, status: 'TODO', startedAt: null } });
    await tx.taskEvent.createMany({
      data: changed.map(t => ({ taskId: t.id, type: 'ASSIGNED' as const, authorId: userId, details: { fields: [], from: assigneeName(t), to: label } })),
    });
    return eligible.map(t => t.id);
  });
  return { assigned, skipped: unique.filter(id => !assigned.includes(id)) };
}

export async function completeMany(ids: string[], userId: string) {
  const ctx = await contextOf(userId);
  const unique = [...new Set(ids)].sort();
  const completed = await prisma.$transaction(async (tx) => {
    const eligible = await lockEligible(tx, unique, ctx, 'complete');
    for (const task of eligible) await tx.task.update({ where: { id: task.id }, data: completion(task, ctx) });
    await tx.taskEvent.createMany({ data: eligible.map(t => ({ taskId: t.id, type: 'COMPLETED' as const, authorId: userId, details: completionDetails(t, ctx) })) });
    return eligible.map(t => t.id);
  });
  return { completed, skipped: unique.filter(id => !completed.includes(id)) };
}

export const reopen = (id: string, userId: string) =>
  perform(id, userId, 'reopen', () => ({
    data: { status: 'TODO', startedAt: null, completedAt: null, completedById: null }, event: { type: 'REOPENED' },
  }), tx => assertNoOtherCleaning(tx, id));

export const cancel = (id: string, reason: string, userId: string) =>
  perform(id, userId, 'cancel', () => ({ data: { status: 'CANCELLED', cancelledAt: new Date() }, event: { type: 'CANCELLED', comment: reason } }));

export async function comment(id: string, text: string, userId: string) {
  const ctx = await contextOf(userId);
  await prisma.$transaction(async (tx) => {
    await lockTask(tx, id, ctx);
    await tx.taskEvent.create({ data: { taskId: id, type: 'COMMENT', authorId: userId, comment: text } });
  });
  return detail(id, ctx);
}

export async function checkItem(id: string, itemId: string, done: boolean, userId: string) {
  const ctx = await contextOf(userId);
  await prisma.$transaction(async (tx) => {
    const task = await lockTask(tx, id, ctx);
    assertAllowed(task, ctx, 'complete');
    // Pas d'événement : l'auteur et l'heure sont sur le point lui-même.
    const { count } = await tx.taskChecklistItem.updateMany({
      where: { id: itemId, taskId: id },
      data:  done ? { doneAt: new Date(), doneById: userId } : { doneAt: null, doneById: null },
    });
    if (!count) throw new NotFoundError('Point de contrôle');
  });
  return detail(id, ctx);
}

// ─── Ménage ──────────────────────────────────────────────────────
// Toujours verrouiller Room avant Task : c'est ce qui garantit une seule tâche ouverte par chambre.

async function lockRooms(tx: Tx, roomIds: string[]) {
  const ids = [...new Set(roomIds)].sort();
  if (ids.length) await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Room" WHERE "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`);
  return ids;
}

const openCleaningWhere = { kind: 'CLEANING', status: { in: OPEN_TASK_STATUSES } } satisfies Prisma.TaskWhereInput;

async function assertNoOtherCleaning(tx: Tx, taskId: string) {
  const task = await tx.task.findUnique({ where: { id: taskId }, select: { kind: true, roomId: true } });
  if (task?.kind !== 'CLEANING' || !task.roomId) return;
  await lockRooms(tx, [task.roomId]);
  if (await tx.task.findFirst({ where: { ...openCleaningWhere, roomId: task.roomId, id: { not: taskId } }, select: { id: true } })) {
    throw new ConflictError('Un ménage est déjà demandé pour cette chambre.');
  }
}

// Un rôle qui ne peut plus recevoir de tâche ne doit jamais bloquer un départ : tâche non attribuée.
async function cleaningTeam(tx: Tx) {
  const { cleaningRoleId } = await getSettings(tx);
  const role = cleaningRoleId ? await tx.role.findUnique({ where: { id: cleaningRoleId }, select: { id: true, name: true } }) : null;
  return role && await roleHasPermission(role.name, 'tasks.view') ? role : null;
}

/** Demande le ménage des chambres qui n'en ont pas déjà un d'ouvert. */
export async function requestCleaning(tx: Tx, roomIds: string[], { userId, bookingId }: { userId?: string; bookingId?: string } = {}) {
  const ids = await lockRooms(tx, roomIds);
  const rooms = await tx.room.findMany({
    where: { id: { in: ids }, tasks: { none: openCleaningWhere } }, select: { id: true, number: true }, orderBy: { number: 'asc' },
  });
  if (!rooms.length) return;
  const today = toDbDate(businessDateOf(new Date()));
  const arrivals = await tx.bookingRoom.findMany({
    where:  { roomId: { in: ids }, arrival: today, booking: { status: { in: ['CONFIRMED', 'AWAITING'] }, ...(bookingId ? { id: { not: bookingId } } : {}) } },
    select: { roomId: true },
  });
  const awaited = new Set(arrivals.map(a => a.roomId));
  const team = await cleaningTeam(tx);
  const tasks = await tx.task.createManyAndReturn({
    data: rooms.map(room => ({
      kind: 'CLEANING' as const, title: `Ménage — chambre ${room.number}`, roomId: room.id, dueDate: today,
      priority: awaited.has(room.id) ? 'URGENT' as const : 'NORMAL' as const,
      assignedRoleId: team?.id ?? null, bookingId: bookingId ?? null, createdById: userId ?? null,
    })),
    select: { id: true },
  });
  await tx.taskEvent.createMany({
    data: tasks.map(t => ({
      taskId: t.id, type: 'CREATED' as const, authorId: userId ?? null,
      details: { to: team?.name ?? null, ...(bookingId ? { auto: 'checkout' } : {}) },
    })),
  });
}

/** Départ annulé : le client est toujours là, le ménage demandé n'a plus lieu d'être. */
export async function cancelBookingCleaning(tx: Tx, bookingId: string, roomIds: string[], userId?: string) {
  const ids = await lockRooms(tx, roomIds);
  await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "bookingId" = ${bookingId} ORDER BY "id" FOR UPDATE`;
  const tasks = await tx.task.findMany({ where: { ...openCleaningWhere, bookingId, roomId: { in: ids } }, select: { id: true } });
  await cancelAutomatically(tx, tasks.map(t => t.id), 'checkout_reverted', userId);
}

async function cancelAutomatically(tx: Tx, ids: string[], auto: 'checkout_reverted' | 'superseded', userId?: string) {
  if (!ids.length) return;
  await tx.task.updateMany({ where: { id: { in: ids } }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
  await tx.taskEvent.createMany({ data: ids.map(taskId => ({ taskId, type: 'CANCELLED' as const, authorId: userId ?? null, details: { auto } })) });
}

/** Chambre déclarée à nettoyer ou propre, depuis l'écran Ménage. Sans effet si elle l'est déjà. */
export async function setRoomCleaning(roomId: string, status: 'DIRTY' | 'CLEAN', userId: string) {
  const ctx = await contextOf(userId);
  await prisma.$transaction(async (tx) => {
    if (!(await tx.room.findUnique({ where: { id: roomId }, select: { id: true } }))) throw new NotFoundError('Chambre');
    if (status === 'DIRTY') { await requestCleaning(tx, [roomId], { userId }); return; }
    await lockRooms(tx, [roomId]);
    await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "roomId" = ${roomId} AND "kind" = 'CLEANING' ORDER BY "id" FOR UPDATE`;
    const tasks = await tx.task.findMany({ where: { ...openCleaningWhere, roomId }, include: taskInclude });
    for (const task of tasks) {
      await tx.task.update({ where: { id: task.id }, data: completion(task, ctx) });
      await tx.taskEvent.create({ data: { taskId: task.id, type: 'COMPLETED', authorId: userId, details: completionDetails(task, ctx) } });
    }
  });
}

// Chambres et leur ménage. Dates de séjour stockées à minuit UTC du jour de l'hôtel.
export async function cleaningBoard() {
  const today = toDbDate(businessDateOf(new Date()));
  const rooms = await prisma.room.findMany({
    select: {
      id: true, number: true, status: true, roomType: { select: { name: true } },
      tasks: {
        where: openCleaningWhere, take: 1,
        select: { id: true, status: true, priority: true, assignee: { select: { name: true } }, assignedRole: { select: { name: true } } },
      },
      bookings: {
        where: { OR: [
          { arrival: today, booking: { status: { in: ['CONFIRMED', 'AWAITING'] } } },
          { departure: { lte: today }, booking: { status: 'CHECKED_IN' } },
        ] },
        select: { booking: { select: { status: true } } },
      },
    },
    orderBy: { number: 'asc' },
  });
  return rooms.map(({ roomType, tasks: [task], bookings, ...room }) => ({
    ...room,
    type:           roomType.name,
    task:           task ? { id: task.id, status: task.status, priority: task.priority, assignee: task.assignee?.name ?? task.assignedRole?.name ?? null } : null,
    arrivalToday:   bookings.some(b => b.booking.status !== 'CHECKED_IN'),
    departureToday: bookings.some(b => b.booking.status === 'CHECKED_IN'),
  }));
}

// ─── Occurrence d'une tâche récurrente ───────────────────────────

type TemplateRow = Prisma.TaskTemplateGetPayload<object>;

// Appelé avec la ligne TaskTemplate verrouillée (taskTemplate.service.ts).
export async function createOccurrence(tx: Tx, template: TemplateRow, day: string) {
  const occurrenceDate = toDbDate(day);
  // Une routine jamais commencée est remplacée par celle du jour : pas de pile de tâches périmées.
  const stale = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Task" WHERE "templateId" = ${template.id} AND "status" = 'TODO' AND "occurrenceDate" < ${occurrenceDate}::date
    ORDER BY "id" FOR UPDATE`;
  await cancelAutomatically(tx, stale.map(t => t.id), 'superseded');

  const target: TaskAssignment | null = template.assigneeId ? { type: 'user', id: template.assigneeId }
    : template.assignedRoleId ? { type: 'role', id: template.assignedRoleId } : null;
  // Compte désactivé ou rôle sans tâches depuis : créée quand même, non attribuée.
  const { label, ...assigned } = await resolveAssignment(tx, target).catch(async (error: unknown) => {
    if (error instanceof BadRequestError) return resolveAssignment(tx, null);
    throw error;
  });
  await tx.task.create({
    data: {
      title: template.title, description: template.description, priority: template.priority, roomId: template.roomId,
      dueDate: occurrenceDate, dueTime: template.dueTime, createdById: template.createdById, ...assigned,
      templateId: template.id, occurrenceDate,
      checklist: { create: template.checklist.map((text, position) => ({ label: text, position })) },
      events:    { create: { type: 'CREATED', details: { to: label, auto: 'template' } } },
    },
  });
}
