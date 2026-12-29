import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { removeTasksDemo, seedTasksDemo } from '../../prisma/seedTasksDemo';
import { prisma, resetDb } from '../helpers/db';
import { createRoom, createStaff } from '../helpers/factories';

const ROLE = 'MAINTENANCE_DEMO_TEST';

describe('Seed de démo des tâches', () => {
  beforeEach(resetDb);
  afterEach(async () => { await resetDb(); await prisma.role.deleteMany({ where: { name: ROLE } }); });

  it('attribue au rôle créé à la main, remplit chaque vue, se rejoue sans doublon et se retire sans toucher aux vraies tâches', async () => {
    const manager = await createStaff('GERANT');
    const worker = await createStaff('HOUSEKEEPING');
    const permission = await prisma.permission.findUniqueOrThrow({ where: { key: 'tasks.view' } });
    const role = await prisma.role.create({ data: { name: ROLE, rolePerms: { create: { permissionId: permission.id } } } });
    await prisma.user.update({ where: { id: worker.user.id }, data: { roleId: role.id } });
    await createRoom();
    const real = await prisma.task.create({ data: { title: 'Vraie tâche', createdById: manager.user.id } });

    await seedTasksDemo(prisma, { reset: true });
    const total = await prisma.task.count();
    await seedTasksDemo(prisma, { reset: true });
    await seedTasksDemo(prisma);
    expect(await prisma.task.count()).toBe(total);
    expect(await prisma.task.count({ where: { assignedRoleId: role.id } })).toBeGreaterThan(0);

    for (const query of ['status=open', 'status=open&due=overdue', 'status=open&due=today', 'status=open&unassigned=true', 'status=done', 'status=cancelled']) {
      const res = await request(app).get(`/api/tasks?${query}`).set(manager.auth).expect(200);
      expect(res.body.meta.total, query).toBeGreaterThan(0);
    }
    expect((await request(app).get('/api/tasks?status=open').set(manager.auth)).body.meta.totalPages).toBeGreaterThan(1);

    // Fermées ou commencées : l'état et l'historique disent la même chose.
    const tasks = await prisma.task.findMany({ where: { id: { not: real.id } }, include: { events: { orderBy: { createdAt: 'asc' } } } });
    for (const task of tasks) {
      expect(task.events[0].type, task.title).toBe('CREATED');
      if (task.status === 'DONE') expect(task.events.at(-1)!.type, task.title).toBe('COMPLETED');
      if (task.status === 'CANCELLED') expect(task.events.at(-1)!.type, task.title).toBe('CANCELLED');
    }

    await removeTasksDemo(prisma);
    expect((await prisma.task.findMany()).map(t => t.id)).toEqual([real.id]);
  });
});
