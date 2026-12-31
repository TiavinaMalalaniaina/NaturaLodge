import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';
import { businessDateOf, fromDbDate, toDbDate } from '../../src/lib/businessDay';
import { generateDueTasks, occursOn } from '../../src/services/taskTemplate.service';

type Auth = { Authorization: string };
// Midi à Antananarivo, `n` jours après aujourd'hui.
const noon = (n: number) => new Date(toDbDate(businessDateOf(new Date())).getTime() + n * 86_400_000 + 9 * 3_600_000);
const body = (extra: Record<string, unknown> = {}) => ({ title: 'Groupe électrogène', frequency: 'DAILY', ...extra });
const post = (auth: Auth, extra?: Record<string, unknown>) => request(app).post('/api/task-templates').set(auth).send(body(extra));
const occurrences = () => prisma.task.findMany({ orderBy: { occurrenceDate: 'asc' }, include: { events: true, checklist: { orderBy: { position: 'asc' } } } });

describe('Tâches récurrentes', () => {
  beforeEach(resetDb);

  it('tombe les bons jours', () => {
    const weekly = { frequency: 'WEEKLY' as const, weekdays: [1, 7], monthDay: null };
    expect(['2027-01-03', '2027-01-04', '2027-01-05'].map(d => occursOn(weekly, d))).toEqual([true, true, false]);
    const monthly = { frequency: 'MONTHLY' as const, weekdays: [], monthDay: 31 };
    expect(['2027-02-27', '2027-02-28', '2028-02-28', '2028-02-29', '2027-01-30', '2027-01-31'].map(d => occursOn(monthly, d)))
      .toEqual([false, true, false, true, false, true]);
  });

  it('crée la tâche du jour avec sa liste de contrôle, une seule fois', async () => {
    const manager = await createStaff('MANAGER');
    await post(manager.auth, { checklist: ['Huile', 'Carburant'], assignment: { type: 'user', id: manager.user.id } }).expect(201);
    await Promise.all([1, 2, 3, 4].map(() => generateDueTasks()));
    const tasks = await occurrences();
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ title: 'Groupe électrogène', status: 'TODO', assigneeId: manager.user.id });
    expect(tasks[0].checklist.map(i => i.label)).toEqual(['Huile', 'Carburant']);
  });

  it('un arrêt de plusieurs jours ne crée que la tâche du jour et remplace celle jamais commencée', async () => {
    const manager = await createStaff('MANAGER');
    await post(manager.auth).expect(201);
    await generateDueTasks(noon(5));
    const tasks = await occurrences();
    expect(tasks.map(t => t.status)).toEqual(['CANCELLED', 'TODO']);
    expect(fromDbDate(tasks[1].occurrenceDate!)).toBe(businessDateOf(noon(5)));
    expect(tasks[0].events.at(-1)?.details).toEqual({ auto: 'superseded' });
  });

  it('garde une tâche commencée', async () => {
    const manager = await createStaff('MANAGER');
    await post(manager.auth, { assignment: { type: 'user', id: manager.user.id } }).expect(201);
    const [task] = await occurrences();
    await request(app).post(`/api/tasks/${task.id}/start`).set(manager.auth).expect(200);
    await generateDueTasks(noon(1));
    expect((await occurrences()).map(t => t.status)).toEqual(['IN_PROGRESS', 'TODO']);
  });

  it('suspendre arrête la création ; modifier ou supprimer ne touche pas aux tâches créées', async () => {
    const manager = await createStaff('MANAGER');
    const { body: template } = await post(manager.auth).expect(201);
    await request(app).post(`/api/task-templates/${template.id}/pause`).set(manager.auth).expect(200);
    await generateDueTasks(noon(1));
    expect(await occurrences()).toHaveLength(1);

    await request(app).patch(`/api/task-templates/${template.id}`).set(manager.auth).send(body({ title: 'Autre' })).expect(200);
    await request(app).delete(`/api/task-templates/${template.id}`).set(manager.auth).expect(204);
    expect(await occurrences()).toEqual([expect.objectContaining({ title: 'Groupe électrogène', status: 'TODO', templateId: null })]);
  });

  it('une heure déjà passée commence demain', async () => {
    const manager = await createStaff('MANAGER');
    const { body: template } = await post(manager.auth, { dueTime: '00:00' }).expect(201);
    // À minuit pile, l'heure n'est pas encore passée.
    if (template.startsOn === businessDateOf(new Date())) return;
    expect(await occurrences()).toHaveLength(0);
    await generateDueTasks(noon(1));
    expect(await occurrences()).toHaveLength(1);
  });

  it('un compte désactivé laisse la tâche non attribuée, sans la perdre', async () => {
    const [manager, gerant] = [await createStaff('MANAGER'), await createStaff('GERANT')];
    await post(manager.auth, { assignment: { type: 'user', id: gerant.user.id } }).expect(201);
    await prisma.user.update({ where: { id: gerant.user.id }, data: { status: 'INACTIVE' } });
    await generateDueTasks(noon(1));
    expect((await occurrences()).at(-1)).toMatchObject({ status: 'TODO', assigneeId: null });
  });

  it('coche un point de contrôle, seulement pour qui peut terminer la tâche', async () => {
    const [manager, cleaner] = [await createStaff('MANAGER'), await createStaff('HOUSEKEEPING')];
    await post(manager.auth, { checklist: ['Huile'], assignment: { type: 'user', id: manager.user.id } }).expect(201);
    const [task] = await occurrences();
    const url = `/api/tasks/${task.id}/checklist/${task.checklist[0].id}`;
    await request(app).put(url).set(cleaner.auth).send({ done: true }).expect(404);
    const res = await request(app).put(url).set(manager.auth).send({ done: true }).expect(200);
    expect(res.body.checklist[0]).toMatchObject({ label: 'Huile', doneBy: { id: manager.user.id } });
    await request(app).post(`/api/tasks/${task.id}/complete`).set(manager.auth).send({}).expect(200);
    await request(app).put(url).set(manager.auth).send({ done: false }).expect(409);
  });

  it('refuse un rythme incomplet et un rôle non autorisé', async () => {
    const [manager, gerant] = [await createStaff('MANAGER'), await createStaff('GERANT')];
    await post(manager.auth, { frequency: 'WEEKLY' }).expect(400);
    await post(manager.auth, { frequency: 'MONTHLY' }).expect(400);
    await post(gerant.auth).expect(403);
  });
});
