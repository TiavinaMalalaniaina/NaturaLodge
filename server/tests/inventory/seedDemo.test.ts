import { beforeEach, describe, expect, it } from 'vitest';
import { prisma, resetDb } from '../helpers/db';
import { createStaff } from '../helpers/factories';
import { seedInventoryCategories } from '../../prisma/seedInventoryCategories';
import { seedInventoryCountsDemo, seedInventoryDemo } from '../../prisma/seedInventoryDemo';

describe('Seed de démo de l’inventaire', () => {
  beforeEach(resetDb);

  it('garde quantité = somme des mouvements, avec un inventaire validé et un en cours, et se rejoue sans doublon', async () => {
    await createStaff('MANAGER');
    await createStaff('GERANT');
    for (let run = 0; run < 2; run++) {
      await seedInventoryCategories(prisma);
      await seedInventoryDemo(prisma);
      await seedInventoryCountsDemo(prisma);
    }

    const items = await prisma.inventoryItem.findMany({ include: { movements: { select: { delta: true } } } });
    expect(items.filter(i => i.parentId == null)).toHaveLength(54);
    for (const item of items) expect(item.movements.reduce((sum, m) => sum + m.delta, 0)).toBe(item.quantity);

    const counts = await prisma.inventoryCount.findMany({ orderBy: { number: 'asc' }, include: { lines: true } });
    expect(counts.map(c => c.status)).toEqual(['VALIDATED', 'IN_PROGRESS']);
    expect(new Set(counts.map(c => c.number)).size).toBe(2);

    const [validated, inProgress] = counts;
    const adjustments = await prisma.inventoryMovement.findMany({ where: { countId: validated.id } });
    expect(adjustments.length).toBeGreaterThan(0);
    expect(adjustments.length).toBe(validated.lines.filter(l => l.adjustment).length);

    const counted = inProgress.lines.filter(l => l.countedQty != null);
    expect(counted.length).toBeGreaterThan(0);
    expect(counted.length).toBeLessThan(inProgress.lines.length);
    for (const line of inProgress.lines) {
      expect(line.expectedQty).toBe(items.find(i => i.id === line.itemId)!.quantity);
    }
  });
});
