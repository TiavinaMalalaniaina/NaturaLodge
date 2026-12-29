import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { invalidatePermissionCache } from '../../src/lib/permissions';
import { businessDateOf } from '../../src/lib/businessDay';
import { isOverdue } from '../../src/lib/taskDue';
import { prisma, resetDb } from '../helpers/db';
import { RoleName, createRoom, createStaff } from '../helpers/factories';

type Auth = { Authorization: string };

// Rôle créé hors du seed, comme celui du maintenancier.
const HANDYMAN = 'MAINTENANCIER_TEST';
const NO_TASKS = 'SANS_TACHES_TEST';
const roleIds: Record<string, string> = {};

const today = () => businessDateOf(new Date());
const daysFromNow = (n: number) => businessDateOf(new Date(Date.now() + n * 86_400_000));

beforeAll(async () => {
  const permission = await prisma.permission.findUniqueOrThrow({ where: { key: 'tasks.view' } });
  await prisma.role.upsert({ where: { name: NO_TASKS }, create: { name: NO_TASKS }, update: {} });
  await prisma.role.upsert({
    where: { name: HANDYMAN }, update: {},
    create: { name: HANDYMAN, rolePerms: { create: { permissionId: permission.id } } },
  });
  for (const role of await prisma.role.findMany()) roleIds[role.name] = role.id;
  invalidatePermissionCache();
});

// Role est une table de référence, conservée par resetDb : ne rien laisser aux autres fichiers.
afterAll(async () => {
  await resetDb();
  await prisma.role.deleteMany({ where: { name: { in: [HANDYMAN, NO_TASKS] } } });
});

const staff = (role: string) => createStaff(role as RoleName);
const toUser = (id: string) => ({ assignment: { type: 'user', id } });
const toRole = (name: string) => ({ assignment: { type: 'role', id: roleIds[name] } });

async function createTask(auth: Auth, body: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/tasks').set(auth).send({ title: 'Changer l’ampoule', ...body });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body as { id: string };
}

const act = (auth: Auth, id: string, action: string, body: Record<string, unknown> = {}) =>
  request(app).post(`/api/tasks/${id}/${action}`).set(auth).send(body);
const read = (auth: Auth, id: string) => request(app).get(`/api/tasks/${id}`).set(auth);
const row = (id: string) => prisma.task.findUniqueOrThrow({ where: { id } });
const eventTypes = async (id: string) =>
  (await prisma.taskEvent.findMany({ where: { taskId: id }, orderBy: { createdAt: 'asc' } })).map(e => e.type);

describe('Tâches : portée', () => {
  beforeEach(resetDb);

  it('un employé voit ses tâches et celles de son rôle, les autres sont introuvables', async () => {
    const [gerant, handyman, cleaner] = [await staff('GERANT'), await staff(HANDYMAN), await staff('HOUSEKEEPING')];
    const own   = await createTask(gerant.auth, toUser(handyman.user.id));
    const team  = await createTask(gerant.auth, toRole(HANDYMAN));
    const other = await createTask(gerant.auth, toUser(cleaner.user.id));
    const none  = await createTask(gerant.auth);

    const mine = await request(app).get('/api/tasks/mine').set(handyman.auth).expect(200);
    expect(mine.body.open.map((t: { id: string }) => t.id).sort()).toEqual([own.id, team.id].sort());

    await read(handyman.auth, team.id).expect(200);
    for (const id of [other.id, none.id]) {
      await read(handyman.auth, id).expect(404);
      for (const action of ['start', 'claim', 'release', 'complete', 'reopen']) await act(handyman.auth, id, action).expect(404);
      await act(handyman.auth, id, 'comments', { comment: 'x' }).expect(404);
      expect(await eventTypes(id)).toEqual(['CREATED']);
    }
  });

  it('réserve la liste complète et la gestion aux permissions dédiées', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const task = await createTask(gerant.auth, toUser(handyman.user.id));
    await request(app).get('/api/tasks').set(handyman.auth).expect(403);
    await request(app).post('/api/tasks').set(handyman.auth).send({ title: 'x' }).expect(403);
    await request(app).post('/api/tasks/assign').set(handyman.auth).send({ ids: [task.id], assignment: null }).expect(403);
    await request(app).post('/api/tasks/batch').set(handyman.auth).send({ titles: ['x'] }).expect(403);
    await request(app).get('/api/tasks/assignees').set(handyman.auth).expect(403);
    await request(app).patch(`/api/tasks/${task.id}`).set(handyman.auth).send({ title: 'x' }).expect(403);
    await request(app).post('/api/tasks/complete').set(handyman.auth).send({ ids: [task.id] }).expect(403);
    await act(handyman.auth, task.id, 'cancel', { reason: 'x' }).expect(403);
  });

  it('suit un changement de rôle sans nouvelle connexion', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const team = await createTask(gerant.auth, toRole(HANDYMAN));
    await read(handyman.auth, team.id).expect(200);
    await prisma.user.update({ where: { id: handyman.user.id }, data: { roleId: roleIds.HOUSEKEEPING } });
    await read(handyman.auth, team.id).expect(404);
  });

  it('ne propose que des personnes actives et des rôles qui voient les tâches, sans coordonnées', async () => {
    const [gerant, handyman, inactive, blind] = [await staff('GERANT'), await staff(HANDYMAN), await staff(HANDYMAN), await staff(NO_TASKS)];
    await prisma.user.update({ where: { id: inactive.user.id }, data: { status: 'INACTIVE' } });

    const { body } = await request(app).get('/api/tasks/assignees').set(gerant.auth).expect(200);
    expect(body.people.map((p: { id: string }) => p.id).sort()).toEqual([gerant.user.id, handyman.user.id].sort());
    expect(Object.keys(body.people[0]).sort()).toEqual(['id', 'name', 'roleName']);
    const roles = body.roles.map((r: { name: string }) => r.name);
    expect(roles).toContain(HANDYMAN);
    expect(roles).not.toContain(NO_TASKS);

    for (const assignment of [toUser(inactive.user.id), toUser(blind.user.id), toRole(NO_TASKS)]) {
      await request(app).post('/api/tasks').set(gerant.auth).send({ title: 'x', ...assignment }).expect(400);
    }
  });
});

describe('Tâches : cycle de vie', () => {
  beforeEach(resetDb);

  it('commencer, commenter, terminer : un événement par action', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toUser(handyman.user.id));
    await act(handyman.auth, id, 'start').expect(200);
    await act(handyman.auth, id, 'start').expect(409);
    await act(handyman.auth, id, 'comments', { comment: 'Il reste 2 ampoules' }).expect(201);
    const done = await act(handyman.auth, id, 'complete', { comment: 'Fait' }).expect(200);

    expect(done.body).toMatchObject({ status: 'DONE', completedBy: { id: handyman.user.id }, actions: ['reopen'] });
    await act(handyman.auth, id, 'complete').expect(409);
    expect(await eventTypes(id)).toEqual(['CREATED', 'STARTED', 'COMMENT', 'COMPLETED']);

    const mine = await request(app).get('/api/tasks/mine').set(handyman.auth).expect(200);
    expect(mine.body.open).toEqual([]);
    expect(mine.body.doneToday.map((t: { id: string }) => t.id)).toEqual([id]);
  });

  it('deux « Je m’en occupe » simultanés : une seule personne obtient la tâche', async () => {
    const [gerant, a, b] = [await staff('GERANT'), await staff(HANDYMAN), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toRole(HANDYMAN));
    const results = await Promise.all([act(a.auth, id, 'claim'), act(b.auth, id, 'claim')]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await eventTypes(id)).filter(t => t === 'CLAIMED')).toHaveLength(1);

    const [winner, loser] = results[0].status === 200 ? [a, b] : [b, a];
    expect((await row(id)).assigneeId).toBe(winner.user.id);
    await act(loser.auth, id, 'complete').expect(409);
    const loserList = await request(app).get('/api/tasks/mine').set(loser.auth).expect(200);
    expect(loserList.body.open).toEqual([]);

    await act(winner.auth, id, 'release').expect(200);
    expect(await row(id)).toMatchObject({ assigneeId: null, assignedRoleId: roleIds[HANDYMAN], status: 'TODO' });
    await act(loser.auth, id, 'claim').expect(200);
  });

  it('terminer une tâche libre de son équipe l’attribue à celui qui l’a faite', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toRole(HANDYMAN));
    await act(handyman.auth, id, 'complete').expect(200);
    expect(await row(id)).toMatchObject({ assigneeId: handyman.user.id, completedById: handyman.user.id });
  });

  it('la gérante termine à la place d’une équipe sans changer l’attribution', async () => {
    const gerant = await staff('GERANT');
    const { id } = await createTask(gerant.auth, toRole('HOUSEKEEPING'));
    await act(gerant.auth, id, 'complete').expect(200);
    expect(await row(id)).toMatchObject({
      status: 'DONE', completedById: gerant.user.id, assigneeId: null, assignedRoleId: roleIds.HOUSEKEEPING,
    });
  });

  it('termine plusieurs tâches et ignore celles déjà fermées', async () => {
    const gerant = await staff('GERANT');
    const [a, b, closed] = [await createTask(gerant.auth), await createTask(gerant.auth), await createTask(gerant.auth)];
    await act(gerant.auth, closed.id, 'cancel', { reason: 'Plus utile' }).expect(200);
    const { body } = await request(app).post('/api/tasks/complete').set(gerant.auth)
      .send({ ids: [a.id, b.id, closed.id, 'inconnue'] }).expect(200);
    expect(body.completed.sort()).toEqual([a.id, b.id].sort());
    expect(body.skipped.sort()).toEqual([closed.id, 'inconnue'].sort());
    expect((await row(closed.id)).status).toBe('CANCELLED');
    expect(await eventTypes(a.id)).toEqual(['CREATED', 'COMPLETED']);
  });

  it('rouvrir : l’auteur le jour même, la gérante à tout moment', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toUser(handyman.user.id));
    await act(handyman.auth, id, 'reopen').expect(409);
    await act(handyman.auth, id, 'complete').expect(200);
    await act(handyman.auth, id, 'reopen').expect(200);
    expect(await row(id)).toMatchObject({ status: 'TODO', completedAt: null, completedById: null });

    await act(handyman.auth, id, 'complete').expect(200);
    await prisma.task.update({ where: { id }, data: { completedAt: new Date(Date.now() - 86_400_000) } });
    await act(handyman.auth, id, 'reopen').expect(403);
    await act(gerant.auth, id, 'reopen').expect(200);
  });

  it('une annulation exige un motif et reste définitive', async () => {
    const gerant = await staff('GERANT');
    const { id } = await createTask(gerant.auth);
    await act(gerant.auth, id, 'cancel').expect(400);
    await act(gerant.auth, id, 'cancel', { reason: 'Doublon' }).expect(200);
    for (const action of ['complete', 'reopen']) await act(gerant.auth, id, action).expect(409);
    await act(gerant.auth, id, 'cancel', { reason: 'Encore' }).expect(409);
    await request(app).patch(`/api/tasks/${id}`).set(gerant.auth).send({ title: 'x' }).expect(409);
    await act(gerant.auth, id, 'comments', { comment: 'Voir l’autre tâche' }).expect(201);
    expect(await eventTypes(id)).toEqual(['CREATED', 'CANCELLED', 'COMMENT']);
  });
});

describe('Tâches : modification et liste', () => {
  beforeEach(resetDb);

  it('réattribuer remet à faire ; modifier autre chose garde l’avancement', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toUser(handyman.user.id));
    await act(handyman.auth, id, 'start').expect(200);
    const patch = (body: object) => request(app).patch(`/api/tasks/${id}`).set(gerant.auth).send(body);

    await patch({ title: 'Changer deux ampoules', ...toUser(handyman.user.id) }).expect(200);
    expect(await row(id)).toMatchObject({ title: 'Changer deux ampoules', status: 'IN_PROGRESS' });
    await patch({ title: 'Changer deux ampoules' }).expect(200);
    await patch(toRole('HOUSEKEEPING')).expect(200);
    expect(await row(id)).toMatchObject({ status: 'TODO', assigneeId: null, assignedRoleId: roleIds.HOUSEKEEPING, startedAt: null });
    // Aucune ligne pour la modification sans effet.
    expect(await eventTypes(id)).toEqual(['CREATED', 'STARTED', 'UPDATED', 'ASSIGNED']);
  });

  it('crée plusieurs tâches avec les mêmes réglages, dans l’ordre saisi', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const batch = (body: object) => request(app).post('/api/tasks/batch').set(gerant.auth).send(body);
    const titles = ['Vider les poubelles', 'Arroser le jardin', 'Vérifier le groupe'];
    const { body } = await batch({ titles, dueDate: today(), priority: 'URGENT', ...toUser(handyman.user.id) }).expect(201);
    expect(body.ids).toHaveLength(3);

    const mine = await request(app).get('/api/tasks/mine').set(handyman.auth).expect(200);
    expect(mine.body.open.map((t: { title: string }) => t.title)).toEqual(titles);
    expect(mine.body.open.every((t: { priority: string; dueDate: string }) => t.priority === 'URGENT' && t.dueDate === today())).toBe(true);
    for (const id of body.ids) expect(await eventTypes(id)).toEqual(['CREATED']);
  });

  it('création multiple : tout ou rien', async () => {
    const gerant = await staff('GERANT');
    const batch = (body: object) => request(app).post('/api/tasks/batch').set(gerant.auth).send(body);
    await batch({ titles: [] }).expect(400);
    await batch({ titles: ['Valide', '   '] }).expect(400);
    await batch({ titles: Array(51).fill('x') }).expect(400);
    await batch({ titles: ['A', 'B'], roomId: 'inconnue' }).expect(400);
    await batch({ titles: ['A', 'B'], dueDate: daysFromNow(-1) }).expect(400);
    expect(await prisma.task.count()).toBe(0);
  });

  it('attribue plusieurs tâches d’un coup', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const assign = (body: object) => request(app).post('/api/tasks/assign').set(gerant.auth).send(body);
    const free    = await createTask(gerant.auth);
    const team    = await createTask(gerant.auth, toRole('HOUSEKEEPING'));
    const started = await createTask(gerant.auth, toUser(handyman.user.id));
    await act(handyman.auth, started.id, 'start').expect(200);
    const closed  = await createTask(gerant.auth);
    await act(gerant.auth, closed.id, 'complete').expect(200);

    const { body } = await assign({ ids: [free.id, team.id, started.id, closed.id], ...toUser(handyman.user.id) }).expect(200);
    expect(body.assigned.sort()).toEqual([free.id, team.id, started.id].sort());
    expect(body.skipped).toEqual([closed.id]);
    for (const { id } of [free, team]) {
      expect(await row(id)).toMatchObject({ assigneeId: handyman.user.id, assignedRoleId: null, status: 'TODO' });
      expect(await eventTypes(id)).toEqual(['CREATED', 'ASSIGNED']);
    }
    // Déjà à cette personne : ni avancement perdu, ni ligne d'historique.
    expect((await row(started.id)).status).toBe('IN_PROGRESS');
    expect(await eventTypes(started.id)).toEqual(['CREATED', 'STARTED']);

    await assign({ ids: [started.id], assignment: null }).expect(200);
    expect(await row(started.id)).toMatchObject({ assigneeId: null, assignedRoleId: null, status: 'TODO' });
    await assign({ ids: [free.id] }).expect(400);
    await assign({ ids: [free.id], ...toRole(NO_TASKS) }).expect(400);
  });

  it('valide l’échéance : pas dans le passé, pas d’heure sans date', async () => {
    const gerant = await staff('GERANT');
    const post = (body: object) => request(app).post('/api/tasks').set(gerant.auth).send({ title: 'x', ...body });
    await post({ dueDate: daysFromNow(-1) }).expect(400);
    await post({ dueTime: '10:00' }).expect(400);
    await post({ dueDate: '2030-02-31' }).expect(400);
    await post({ roomId: 'inconnue' }).expect(400);
    const { body } = await post({ dueDate: daysFromNow(1), dueTime: '10:00' }).expect(201);
    expect(body).toMatchObject({ dueDate: daysFromNow(1), dueTime: '10:00', isOverdue: false });

    // Une tâche déjà en retard reste modifiable sans toucher à sa date.
    await prisma.task.update({ where: { id: body.id }, data: { dueDate: new Date(`${daysFromNow(-2)}T00:00:00Z`) } });
    const edited = await request(app).patch(`/api/tasks/${body.id}`).set(gerant.auth).send({ priority: 'URGENT' }).expect(200);
    expect(edited.body.isOverdue).toBe(true);
    const cleared = await request(app).patch(`/api/tasks/${body.id}`).set(gerant.auth).send({ dueDate: null }).expect(200);
    expect(cleared.body).toMatchObject({ dueDate: null, dueTime: null, isOverdue: false });
  });

  it('trie par échéance puis urgence, et filtre', async () => {
    const [gerant, handyman] = [await staff('GERANT'), await staff(HANDYMAN)];
    const room = await createRoom();
    const undated = await createTask(gerant.auth, { title: 'Sans date', priority: 'URGENT' });
    const later   = await createTask(gerant.auth, { title: 'Plus tard', dueDate: daysFromNow(3), roomId: room.id });
    const normal  = await createTask(gerant.auth, { title: 'Aujourd’hui', dueDate: today() });
    const urgent  = await createTask(gerant.auth, { title: 'Pompe', dueDate: today(), priority: 'URGENT', ...toUser(handyman.user.id) });
    const late    = await createTask(gerant.auth, { title: 'En retard', ...toRole(HANDYMAN) });
    await prisma.task.update({ where: { id: late.id }, data: { dueDate: new Date(`${daysFromNow(-1)}T00:00:00Z`) } });
    const done    = await createTask(gerant.auth, { title: 'Finie' });
    await act(gerant.auth, done.id, 'complete').expect(200);

    const ids = async (query: Record<string, string>) =>
      (await request(app).get('/api/tasks').query(query).set(gerant.auth).expect(200)).body.data.map((t: { id: string }) => t.id);
    expect(await ids({})).toEqual([late.id, urgent.id, normal.id, later.id, undated.id]);
    expect(await ids({ due: 'overdue' })).toEqual([late.id]);
    expect(await ids({ due: 'today' })).toEqual([urgent.id, normal.id]);
    expect(await ids({ unassigned: 'true' })).toEqual([normal.id, later.id, undated.id]);
    expect(await ids({ assigneeId: handyman.user.id })).toEqual([urgent.id]);
    expect(await ids({ roleId: roleIds[HANDYMAN] })).toEqual([late.id]);
    expect(await ids({ roomId: room.id })).toEqual([later.id]);
    expect(await ids({ search: 'pompe' })).toEqual([urgent.id]);
    expect(await ids({ status: 'done' })).toEqual([done.id]);
    expect(await ids({ limit: '2', page: '2' })).toEqual([normal.id, later.id]);
  });

  it('supprimer un employé rend sa tâche à l’équipe', async () => {
    const [gerant, a, b] = [await staff('GERANT'), await staff(HANDYMAN), await staff(HANDYMAN)];
    const { id } = await createTask(gerant.auth, toRole(HANDYMAN));
    await act(a.auth, id, 'claim').expect(200);
    await prisma.user.delete({ where: { id: a.user.id } });
    await act(b.auth, id, 'claim').expect(200);
    expect((await row(id)).assigneeId).toBe(b.user.id);
  });
});

describe('Tâches : retard en heure d’Antananarivo (UTC+3)', () => {
  const task = (dueTime: string | null) => ({ status: 'TODO' as const, dueDate: new Date('2026-12-29T00:00:00Z'), dueTime });

  it('sans heure : en retard à minuit heure locale, alors qu’il est encore la veille en UTC', () => {
    expect(isOverdue(task(null), new Date('2026-12-29T20:59:00Z'))).toBe(false); // 23:59 le 29
    expect(isOverdue(task(null), new Date('2026-12-29T21:00:00Z'))).toBe(true);  // 00:00 le 30
  });

  it('avec heure : en retard dès l’heure passée', () => {
    expect(isOverdue(task('14:00'), new Date('2026-12-29T11:00:00Z'))).toBe(false); // 14:00
    expect(isOverdue(task('14:00'), new Date('2026-12-29T11:01:00Z'))).toBe(true);
    expect(isOverdue(task('00:30'), new Date('2026-12-28T21:15:00Z'))).toBe(false); // 00:15 le 29
  });

  it('une tâche fermée n’est jamais en retard', () => {
    expect(isOverdue({ ...task(null), status: 'DONE' }, new Date('2027-01-05T00:00:00Z'))).toBe(false);
  });
});
