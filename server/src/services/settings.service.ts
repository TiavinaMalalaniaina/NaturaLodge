import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { UpdateSettingsInput } from '../validation/settings.schema';

type PrismaOrTx = Prisma.TransactionClient | typeof prisma;

const SETTINGS_ID = 'default';

export async function getSettings(client: PrismaOrTx = prisma) {
  const row = await client.hotelSettings.findUnique({ where: { id: SETTINGS_ID } });
  return { defaultTaxRate: row?.defaultTaxRate ?? 0 };
}

export async function updateSettings(data: UpdateSettingsInput) {
  const row = await prisma.hotelSettings.upsert({
    where:  { id: SETTINGS_ID },
    create: { id: SETTINGS_ID, ...data },
    update: data,
  });
  return { defaultTaxRate: row.defaultTaxRate };
}
