import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuditLogQueryParams } from '../validation/auditLog.schema';
import { describeRequest } from '../lib/auditActions';
import { loadLabels } from '../lib/auditLabels';

export async function list(params: AuditLogQueryParams) {
  const { page, limit, userId, resourceType, failed, dateFrom, dateTo } = params;
  const skip = (page - 1) * limit;

  const where: Prisma.AuditLogWhereInput = {
    ...(userId       ? { userId }       : {}),
    ...(resourceType ? { resourceType } : {}),
    ...(failed       ? { statusCode: { gte: 400 } } : {}),
    ...(dateFrom || dateTo ? {
      createdAt: {
        ...(dateFrom ? { gte: new Date(dateFrom) } : {}),
        ...(dateTo   ? { lte: new Date(dateTo) }   : {}),
      },
    } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.auditLog.findMany({
      where, skip, take: limit,
      include: { user: { select: { id: true, name: true, role: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.auditLog.count({ where }),
  ]);

  const described = rows.map(row => ({ row, ...describeRequest(row) }));
  const current = await loadLabels(described.flatMap(d => d.refs));

  const data = described.map(({ row: { user, labels: saved, ...row }, action, target, params, refs }) => {
    // Le nom enregistré au moment de l'action l'emporte ; les lignes plus anciennes prennent l'actuel.
    const names = { ...current, ...(saved as Record<string, string> | null) };
    return {
      ...row,
      // Le rôle est une table : le client attend son nom, pas l'objet.
      user:   user ? { id: user.id, name: user.name, role: user.role.name } : null,
      action,
      params,
      target: target ? { ...target, label: names[target.id] ?? null, exists: target.id in current } : null,
      labels: Object.fromEntries(refs.filter(r => names[r.id]).map(r => [r.id, names[r.id]])),
    };
  });

  return {
    data,
    meta: {
      total, page, limit,
      totalPages:  Math.ceil(total / limit),
      hasNextPage: page * limit < total,
      hasPrevPage: page > 1,
    },
  };
}

export async function listResourceTypes(): Promise<string[]> {
  const rows = await prisma.auditLog.findMany({
    where:    { resourceType: { not: null } },
    select:   { resourceType: true },
    distinct: ['resourceType'],
    orderBy:  { resourceType: 'asc' },
  });
  return rows.map(r => r.resourceType!);
}

/** Auteurs présents dans le journal, pour le filtre : lire le journal n'exige pas `staff.view`. */
export async function listAuthors() {
  return prisma.user.findMany({ where: { auditLogs: { some: {} } }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
}
