import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';

describe('Notes internes d’un client', () => {
  beforeEach(resetDb);

  it('renvoient le rôle de l’auteur sous forme de nom, à l’ajout comme sur la fiche', async () => {
    const manager = await createStaff('MANAGER');
    const guest = await prisma.guest.create({ data: { name: 'Client test' } });

    const added = await request(app).post(`/api/guests/${guest.id}/notes`).set(manager.auth).send({ content: 'Allergique aux arachides' });
    expect(added.status).toBeLessThan(300);
    expect(added.body.author).toEqual({ id: manager.user.id, name: manager.user.name, role: 'MANAGER' });

    const profile = await request(app).get(`/api/guests/${guest.id}`).set(manager.auth).expect(200);
    expect(profile.body.notes[0].author.role).toBe('MANAGER');
  });
});
