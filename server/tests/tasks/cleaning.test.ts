import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff, createRoom, day, insertBooking } from '../helpers/factories';
import { businessDateOf, toDbDate } from '../../src/lib/businessDay';

type Auth = { Authorization: string };
let teamId: string;

beforeAll(async () => {
  teamId = (await prisma.role.findUniqueOrThrow({ where: { name: 'HOUSEKEEPING' } })).id;
  await prisma.hotelSettings.update({ where: { id: 'default' }, data: { cleaningRoleId: teamId } });
});
afterAll(async () => { await prisma.hotelSettings.update({ where: { id: 'default' }, data: { cleaningRoleId: null } }); });

const setStatus = (auth: Auth, id: string, status: string) => request(app).patch(`/api/bookings/${id}/status`).set(auth).send({ status });
const clean = (auth: Auth, roomId: string, status: string) => request(app).put(`/api/rooms/${roomId}/cleaning`).set(auth).send({ status });
const cleanings = (roomId: string) => prisma.task.findMany({ where: { roomId, kind: 'CLEANING' }, include: { events: true }, orderBy: { createdAt: 'asc' } });
const needsCleaning = async (auth: Auth, roomId: string) =>
  (await request(app).get(`/api/rooms/${roomId}`).set(auth).expect(200)).body.needsCleaning as boolean;

describe('Ménage des chambres', () => {
  beforeEach(resetDb);

  it('le départ demande le ménage à l’équipe, terminer la tâche rend la chambre propre', async () => {
    const admin = await createStaff('ADMIN');
    const cleaner = await createStaff('HOUSEKEEPING');
    const { booking, room } = await insertBooking('CHECKED_IN', { arrival: day(-2), departure: day(0) });
    expect(await needsCleaning(admin.auth, room.id)).toBe(false);

    await setStatus(admin.auth, booking.id, 'CHECKED_OUT').expect(200);
    const [task] = await cleanings(room.id);
    expect(task).toMatchObject({ status: 'TODO', priority: 'NORMAL', assignedRoleId: teamId, bookingId: booking.id });
    expect(await needsCleaning(admin.auth, room.id)).toBe(true);

    // Un second appel sur une réservation déjà terminée ne redemande rien.
    await request(app).post(`/api/tasks/${task.id}/complete`).set(cleaner.auth).send({}).expect(200);
    expect(await needsCleaning(admin.auth, room.id)).toBe(false);
    await setStatus(admin.auth, booking.id, 'CHECKED_OUT');
    expect(await cleanings(room.id)).toHaveLength(1);
  });

  it('la tâche est urgente si un client arrive le jour même', async () => {
    const admin = await createStaff('ADMIN');
    const today = toDbDate(businessDateOf(new Date()));
    const { booking, room, guest } = await insertBooking('CHECKED_IN', { arrival: day(-2), departure: today });
    await prisma.booking.create({ data: {
      guestId: guest.id, status: 'CONFIRMED', arrival: today, departure: day(3), totalAmount: 1,
      rooms: { create: [{ roomId: room.id, roomRate: 1, arrival: today, departure: day(3) }] },
    } });
    await setStatus(admin.auth, booking.id, 'CHECKED_OUT').expect(200);
    expect((await cleanings(room.id))[0].priority).toBe('URGENT');
    const board = await request(app).get('/api/rooms/cleaning').set(admin.auth).expect(200);
    expect(board.body).toEqual([expect.objectContaining({ id: room.id, arrivalToday: true, departureToday: false, task: expect.objectContaining({ status: 'TODO' }) })]);
  });

  it('annuler le départ annule le ménage demandé', async () => {
    const admin = await createStaff('ADMIN');
    const { booking, room } = await insertBooking('CHECKED_IN', { arrival: day(-1), departure: day(1) });
    await setStatus(admin.auth, booking.id, 'CHECKED_OUT').expect(200);
    await setStatus(admin.auth, booking.id, 'CHECKED_IN').expect(200);
    const [task] = await cleanings(room.id);
    expect(task.status).toBe('CANCELLED');
    expect(task.events.at(-1)?.details).toEqual({ auto: 'checkout_reverted' });
  });

  it('changer un client installé de chambre demande le ménage de l’ancienne seulement', async () => {
    const admin = await createStaff('ADMIN');
    const { booking, room } = await insertBooking('CHECKED_IN', { arrival: day(-1), departure: day(2) });
    const target = await createRoom();
    await request(app).patch(`/api/bookings/${booking.id}/reassign`).set(admin.auth).send({ oldRoomId: room.id, newRoomId: target.id }).expect(200);
    expect(await cleanings(room.id)).toHaveLength(1);
    expect(await cleanings(target.id)).toHaveLength(0);
  });

  it('jamais deux ménages ouverts pour une chambre, même demandés en même temps ou rouverts', async () => {
    const gerant = await createStaff('GERANT');
    const room = await createRoom();
    const results = await Promise.all([1, 2, 3, 4].map(() => clean(gerant.auth, room.id, 'DIRTY')));
    expect(results.map(r => r.status)).toEqual([204, 204, 204, 204]);
    const [first, ...others] = await cleanings(room.id);
    expect(others).toEqual([]);

    await clean(gerant.auth, room.id, 'CLEAN').expect(204);
    await clean(gerant.auth, room.id, 'CLEAN').expect(204);
    await clean(gerant.auth, room.id, 'DIRTY').expect(204);
    await request(app).post(`/api/tasks/${first.id}/reopen`).set(gerant.auth).send({}).expect(409);
    const all = await cleanings(room.id);
    expect(all.map(t => t.status)).toEqual(['DONE', 'TODO']);
    expect(all[0].events.map(e => e.type).sort()).toEqual(['COMPLETED', 'CREATED']);
  });

  it('un ménage ne change pas de chambre', async () => {
    const gerant = await createStaff('GERANT');
    const [room, other] = [await createRoom(), await createRoom()];
    await clean(gerant.auth, room.id, 'DIRTY').expect(204);
    const [task] = await cleanings(room.id);
    await request(app).patch(`/api/tasks/${task.id}`).set(gerant.auth).send({ roomId: other.id }).expect(400);
    await request(app).patch(`/api/tasks/${task.id}`).set(gerant.auth).send({ roomId: room.id, priority: 'URGENT' }).expect(200);
  });

  it('un départ aboutit même si l’équipe de ménage n’est pas réglée', async () => {
    const admin = await createStaff('ADMIN');
    await request(app).patch('/api/settings').set(admin.auth).send({ cleaningRoleId: null }).expect(200);
    try {
      const { booking, room } = await insertBooking('CHECKED_IN', { arrival: day(-1), departure: day(0) });
      await setStatus(admin.auth, booking.id, 'CHECKED_OUT').expect(200);
      expect((await cleanings(room.id))[0]).toMatchObject({ assignedRoleId: null, assigneeId: null });
    } finally {
      const res = await request(app).patch('/api/settings').set(admin.auth).send({ cleaningRoleId: teamId }).expect(200);
      expect(res.body).toEqual({ defaultTaxRate: 20, cleaningRoleId: teamId });
    }
  });
});
