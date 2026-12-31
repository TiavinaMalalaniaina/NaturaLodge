import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { BadRequestError } from '../errors/AppError';
import { UpdateSettingsInput } from '../validation/settings.schema';

type PrismaOrTx = Prisma.TransactionClient | typeof prisma;

const SETTINGS_ID = 'default';

export async function getSettings(client: PrismaOrTx = prisma) {
  const row = await client.hotelSettings.findUnique({ where: { id: SETTINGS_ID } });
  return { defaultTaxRate: row?.defaultTaxRate ?? 0, cleaningRoleId: row?.cleaningRoleId ?? null };
}

export async function updateSettings(data: UpdateSettingsInput) {
  if (data.cleaningRoleId && !(await prisma.role.findUnique({ where: { id: data.cleaningRoleId }, select: { id: true } }))) {
    throw new BadRequestError('Rôle introuvable.');
  }
  await prisma.hotelSettings.upsert({
    where:  { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...data },
    update: data,
  });
  return getSettings();
}
