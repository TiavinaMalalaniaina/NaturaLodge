import bcrypt from 'bcryptjs';
import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { invalidatePermissionCache } from '../../src/lib/permissions';
import { prisma, resetDb } from '../helpers/db';
import { createStaff, RoleName } from '../helpers/factories';

const PASSWORD = 'Provisoire-1';
const NEW_PASSWORD = 'Definitif-22';

const roleId = async (name: RoleName) => (await prisma.role.findUniqueOrThrow({ where: { name } })).id;
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

async function withPassword(role: RoleName, username: string) {
  const staff = await createStaff(role);
  await prisma.user.update({ where: { id: staff.user.id }, data: { username, password: await bcrypt.hash(PASSWORD, 4), isFirstLogin: false } });
  return staff;
}
const login = (username: string, password = PASSWORD) => request(app).post('/api/auth/login').send({ username, password });

// Accorde une permission le temps d'un test : la matrice est une donnée de référence, jamais vidée.
async function withPermission(role: RoleName, key: string, run: () => Promise<void>) {
  const permission = await prisma.permission.findUniqueOrThrow({ where: { key } });
  const link = await prisma.rolePermission.create({ data: { roleId: await roleId(role), permissionId: permission.id } });
  invalidatePermissionCache();
  try { await run(); } finally {
    await prisma.rolePermission.delete({ where: { id: link.id } });
    invalidatePermissionCache();
  }
}

beforeEach(resetDb);

describe('Personnel — sessions', () => {
  it('une désactivation coupe l’accès tout de suite, et une réactivation ne rouvre pas l’ancienne session', async () => {
    const admin = await createStaff('ADMIN');
    const member = await createStaff('GERANT');
    await request(app).get('/api/auth/me').set(member.auth).expect(200);

    await request(app).patch(`/api/staff/${member.user.id}`).set(admin.auth).send({ status: 'INACTIVE' }).expect(200);
    await request(app).get('/api/auth/me').set(member.auth).expect(401);

    await request(app).patch(`/api/staff/${member.user.id}`).set(admin.auth).send({ status: 'ACTIVE' }).expect(200);
    await request(app).get('/api/auth/me').set(member.auth).expect(401);
  });

  it('un changement de rôle s’applique au jeton déjà émis', async () => {
    const admin = await createStaff('ADMIN');
    const member = await createStaff('MANAGER');
    await request(app).get('/api/staff').set(member.auth).expect(200);
    await request(app).patch(`/api/staff/${member.user.id}`).set(admin.auth).send({ roleId: await roleId('HOUSEKEEPING') }).expect(200);
    await request(app).get('/api/staff').set(member.auth).expect(403);
  });

  it('déconnecte un compte de tous ses appareils sans le désactiver', async () => {
    const admin = await createStaff('ADMIN');
    const member = await withPassword('GERANT', 'rivo');
    await request(app).post(`/api/staff/${member.user.id}/revoke-sessions`).set(admin.auth).expect(204);
    await request(app).get('/api/auth/me').set(member.auth).expect(401);
    const res = await login('rivo').expect(200);
    await request(app).get('/api/auth/me').set(bearer(res.body.token)).expect(200);
  });
});

describe('Personnel — dernière activité', () => {
  it('suit l’utilisation de l’application, sans écrire à chaque requête', async () => {
    const member = await createStaff('GERANT');
    const lastActive = async () => (await prisma.user.findUniqueOrThrow({ where: { id: member.user.id } })).lastActiveAt;
    const setLastActive = (minutesAgo: number) => {
      const date = new Date(Date.now() - minutesAgo * 60_000);
      return prisma.user.update({ where: { id: member.user.id }, data: { lastActiveAt: date } }).then(() => date);
    };
    const use = () => request(app).get('/api/auth/me').set(member.auth).expect(200);

    await request(app).get('/api/website-requests/events').set(member.auth).expect(200);
    expect(await lastActive()).toBeNull();

    await use();
    expect(await lastActive()).not.toBeNull();

    const recent = await setLastActive(2);
    await use();
    expect(await lastActive()).toEqual(recent);

    const old = await setLastActive(60);
    await use();
    expect((await lastActive())!.getTime()).toBeGreaterThan(old.getTime());
  });
});

describe('Personnel — mot de passe', () => {
  it('réinitialisation : sessions fermées, puis changement obligatoire à la connexion', async () => {
    const admin = await createStaff('ADMIN');
    const member = await withPassword('GERANT', 'rivo');
    await request(app).patch(`/api/staff/${member.user.id}/password`).set(admin.auth).send({ password: 'Temporaire-9' }).expect(200);
    await request(app).get('/api/auth/me').set(member.auth).expect(401);
    await login('rivo').expect(401);

    const first = await login('rivo', 'Temporaire-9').expect(200);
    expect(first.body.requiresPasswordChange).toBe(true);
    const { token } = first.body;
    await request(app).patch('/api/auth/reset-password').send({ body: { token, password: 'Temporaire-9' } }).expect(400);
    await request(app).patch('/api/auth/reset-password').send({ body: { token, password: NEW_PASSWORD } }).expect(200);
    expect((await login('rivo', NEW_PASSWORD).expect(200)).body.requiresPasswordChange).toBe(false);
  });

  it('le nouveau mot de passe n’apparaît jamais dans le journal d’audit, même imbriqué', async () => {
    await request(app).patch('/api/auth/reset-password').send({ body: { token: 'jeton-secret', password: NEW_PASSWORD } }).expect(400);
    const entry = await vi.waitFor(() => prisma.auditLog.findFirstOrThrow({ where: { path: '/api/auth/reset-password' } }));
    expect(JSON.stringify(entry.body)).not.toMatch(/jeton-secret|Definitif/);
  });

  it('chacun change le sien : les autres appareils sont déconnectés, celui-ci continue', async () => {
    const member = await withPassword('HOUSEKEEPING', 'rivo');
    const change = (body: object) => request(app).post('/api/auth/me/password').set(member.auth).send(body);
    await change({ currentPassword: 'faux-mot-de-passe', newPassword: NEW_PASSWORD }).expect(400);
    const res = await change({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD }).expect(200);
    await request(app).get('/api/auth/me').set(member.auth).expect(401);
    await request(app).get('/api/auth/me').set(bearer(res.body.token)).expect(200);
  });

  it('bloque après 8 échecs, sans bloquer les autres comptes', async () => {
    await withPassword('GERANT', 'cible');
    await withPassword('GERANT', 'autre');
    for (let i = 0; i < 8; i++) await login('cible', 'mauvais-mdp').expect(401);
    await login('cible').expect(429);
    await login('autre').expect(200);
  });
});

describe('Personnel — connexion', () => {
  it('ignore la casse du nom d’utilisateur et refuse un doublon qui n’en diffère que par elle', async () => {
    const admin = await createStaff('ADMIN');
    await withPassword('GERANT', 'rivo');
    await login('Rivo ').expect(200);
    await login('riv_').expect(401);
    const body = { username: 'RIVO', name: 'Autre', password: PASSWORD, roleId: await roleId('GERANT') };
    await request(app).post('/api/staff').set(admin.auth).send(body).expect(409);
  });
});

describe('Personnel — droits', () => {
  it('un MANAGER ne touche pas à un compte ADMIN', async () => {
    const admin = await createStaff('ADMIN');
    const manager = await createStaff('MANAGER');
    await request(app).patch(`/api/staff/${admin.user.id}`).set(manager.auth).send({ name: 'Pirate' }).expect(403);
    const res = await request(app).get(`/api/staff/${admin.user.id}`).set(manager.auth).expect(200);
    expect(res.body.actions).toEqual([]);
    expect(res.body).not.toHaveProperty('password');
  });

  it('un rôle qui gère le personnel sans être administrateur ne peut ni créer d’ADMIN, ni en promouvoir un', async () => {
    const manager = await createStaff('MANAGER');
    const member = await createStaff('GERANT');
    const adminRole = await roleId('ADMIN');
    await withPermission('MANAGER', 'staff.create', async () => {
      const body = { username: 'nouveau', name: 'Nouveau', password: PASSWORD, roleId: adminRole };
      await request(app).post('/api/staff').set(manager.auth).send(body).expect(403);
      await request(app).post('/api/staff').set(manager.auth).send({ ...body, roleId: await roleId('GERANT') }).expect(201);
    });
    await withPermission('MANAGER', 'staff.assign_role', async () => {
      await request(app).patch(`/api/staff/${member.user.id}`).set(manager.auth).send({ roleId: adminRole }).expect(403);
      const roles = await request(app).get('/api/staff/roles').set(manager.auth).expect(200);
      expect(roles.body.find((r: { name: string }) => r.name === 'ADMIN').assignable).toBe(false);
    });
  });

  it('personne ne change son propre rôle ou statut', async () => {
    const admin = await createStaff('ADMIN');
    await request(app).patch(`/api/staff/${admin.user.id}`).set(admin.auth).send({ status: 'INACTIVE' }).expect(403);
    await request(app).patch(`/api/staff/${admin.user.id}`).set(admin.auth).send({ name: 'Nouveau nom' }).expect(200);
  });

  it('deux administrateurs qui se désactivent en même temps : il en reste un', async () => {
    const [a, b] = [await createStaff('ADMIN'), await createStaff('ADMIN')];
    await Promise.all([
      request(app).patch(`/api/staff/${b.user.id}`).set(a.auth).send({ status: 'INACTIVE' }),
      request(app).patch(`/api/staff/${a.user.id}`).set(b.auth).send({ status: 'INACTIVE' }),
    ]);
    expect(await prisma.user.count({ where: { status: 'ACTIVE' } })).toBe(1);
  });

  it('supprime un compte jamais utilisé, refuse un compte qui a servi', async () => {
    const admin = await createStaff('ADMIN');
    const unused = await createStaff('GERANT');
    const used = await createStaff('GERANT');
    await prisma.user.update({ where: { id: used.user.id }, data: { lastLogin: new Date() } });
    await request(app).delete(`/api/staff/${unused.user.id}`).set(admin.auth).expect(204);
    await request(app).delete(`/api/staff/${used.user.id}`).set(admin.auth).expect(409);
  });
});

describe('Mon compte', () => {
  it('modifie son nom et son email, mais pas son rôle ; email déjà pris refusé', async () => {
    const other = await createStaff('GERANT');
    await prisma.user.update({ where: { id: other.user.id }, data: { email: 'pris@example.com' } });
    const me = await createStaff('HOUSEKEEPING');
    const patch = (body: object) => request(app).patch('/api/auth/me').set(me.auth).send(body);

    const res = await patch({ name: 'Rasoa', email: 'Rasoa@Example.com', roleId: await roleId('ADMIN') }).expect(200);
    expect(res.body).toMatchObject({ name: 'Rasoa', email: 'rasoa@example.com', role: 'HOUSEKEEPING' });
    await patch({ email: 'PRIS@example.com' }).expect(409);
    expect((await patch({ email: null }).expect(200)).body.email).toBeNull();
  });
});
