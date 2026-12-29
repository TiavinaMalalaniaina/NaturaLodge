import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createGuest, createRoom, createStaff, insertBooking } from '../helpers/factories';

// La ligne est écrite après la réponse : on l'attend.
async function entryFor(method: string, path: string) {
  return vi.waitFor(async () => {
    const row = await prisma.auditLog.findFirst({ where: { method, path } });
    if (!row) throw new Error(`Aucune ligne pour ${method} ${path}`);
    return row;
  }, { timeout: 5_000 });
}

describe('Journal d’audit', () => {
  beforeEach(resetDb);

  it('renvoie le rôle de l’auteur sous forme de nom, pas d’objet', async () => {
    const admin = await createStaff('ADMIN');
    const manager = await createStaff('MANAGER');
    await prisma.auditLog.create({ data: { userId: manager.user.id, method: 'POST', path: '/api/guests', statusCode: 201 } });

    const res = await request(app).get('/api/audit-logs').set(admin.auth).expect(200);
    const entry = res.body.data.find((e: { path: string }) => e.path === '/api/guests');
    expect(entry.user).toEqual({ id: manager.user.id, name: manager.user.name, role: 'MANAGER' });
  });

  it('garde le nom d’un élément supprimé', async () => {
    const admin = await createStaff('ADMIN');
    const guest = await createGuest('Rakoto Jean');
    const path = `/api/guests/${guest.id}`;
    await request(app).delete(path).set(admin.auth).expect(r => expect(r.status).toBeLessThan(300));
    await entryFor('DELETE', path);

    const res = await request(app).get('/api/audit-logs').set(admin.auth).expect(200);
    expect(res.body.data[0]).toMatchObject({
      action: 'guest_delete',
      target: { type: 'guest', id: guest.id, label: 'Rakoto Jean', exists: false },
    });
  });

  it('nomme l’élément créé et ceux que la requête cite', async () => {
    const admin = await createStaff('ADMIN');
    const { booking } = await insertBooking('CONFIRMED', { guestName: 'Rasoa' });
    const room = await createRoom();
    const path = `/api/bookings/${booking.id}/rooms`;
    await request(app).post(path).set(admin.auth).send({ roomId: room.id }).expect(r => expect(r.status).toBeLessThan(300));
    await entryFor('POST', path);

    const created = await request(app).post('/api/guests').set(admin.auth).send({ name: 'Nouvelle Cliente' }).expect(201);
    expect((await entryFor('POST', '/api/guests')).resourceId).toBe(created.body.id);

    const res = await request(app).get('/api/audit-logs').set(admin.auth).expect(200);
    const byAction = Object.fromEntries(res.body.data.map((e: { action: string }) => [e.action, e]));
    expect(byAction.booking_room_add.target.label).toContain('Rasoa');
    expect(byAction.booking_room_add.labels[room.id]).toBe(room.number);
    expect(byAction.guest_create.target).toMatchObject({ label: 'Nouvelle Cliente', exists: true });
  });

  it('enregistre la raison d’un refus, et sait ne montrer que les refus', async () => {
    const admin = await createStaff('ADMIN');
    const { booking } = await insertBooking('CONFIRMED');
    const path = `/api/bookings/${booking.id}/close`;
    const refused = await request(app).patch(path).set(admin.auth).expect(409);
    expect((await entryFor('PATCH', path)).error).toBe(refused.body.error);
    await prisma.auditLog.create({ data: { method: 'POST', path: '/api/guests', statusCode: 201 } });

    const res = await request(app).get('/api/audit-logs?failed=true').set(admin.auth).expect(200);
    expect(res.body.data.map((e: { action: string }) => e.action)).toEqual(['booking_close']);
  });

  it('nomme aussi les éléments des lignes enregistrées avant les libellés', async () => {
    const admin = await createStaff('ADMIN');
    const { booking } = await insertBooking('CHECKED_IN', { guestName: 'Ancien Client' });
    await prisma.auditLog.create({
      data: { method: 'PATCH', path: `/api/bookings/${booking.id}/status`, resourceType: 'bookings', resourceId: booking.id, statusCode: 200, body: { status: 'CHECKED_OUT' } },
    });
    const res = await request(app).get('/api/audit-logs').set(admin.auth).expect(200);
    expect(res.body.data[0].action).toBe('booking_check_out');
    expect(res.body.data[0].target.label).toContain('Ancien Client');
  });

  it('attribue la connexion au compte qui se connecte, sans garder le mot de passe', async () => {
    const admin = await createStaff('ADMIN');
    const secret = randomUUID();
    await prisma.user.update({ where: { id: admin.user.id }, data: { password: await bcrypt.hash(secret, 4), isFirstLogin: false } });
    await request(app).post('/api/auth/login').send({ username: admin.user.username, password: secret }).expect(200);
    const row = await entryFor('POST', '/api/auth/login');
    expect(row.userId).toBe(admin.user.id);
    expect(JSON.stringify(row)).not.toContain(secret);

    const authors = await request(app).get('/api/audit-logs/users').set(admin.auth).expect(200);
    expect(authors.body).toEqual([{ id: admin.user.id, name: admin.user.name }]);
  });

  it('ne recopie pas un fichier envoyé', async () => {
    const path = '/api/public/reservation-requests/r1/proofs';
    await request(app).post(path).set('Content-Type', 'image/png').send(Buffer.from('faux fichier')).expect(r => expect(r.status).toBeGreaterThanOrEqual(400));
    expect((await entryFor('POST', path)).body).toBeNull();
  });
});
