import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';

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
});
