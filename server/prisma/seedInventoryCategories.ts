import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { config } from 'dotenv'

// Catégories d'inventaire de départ (docs/conception/INVENTAIRE.md) : une par lieu de rangement ou
// par personne qui compte, les tailles et couleurs passant en variantes d'article. Upsert par
// `name` : rejouable sans dupliquer, et sans réactiver ni renommer une catégorie modifiée depuis.
export const INVENTORY_CATEGORIES = [
  'Literie',
  'Linge de bain',
  'Vaisselle et couverts',
  'Cuisine',
  'Produits d\'accueil',
  'Entretien et ménage',
  'Énergie et eau',
  'Quincaillerie et bricolage',
  'Mobilier et équipements de chambre',
  'Loisirs et extérieur',
] as const

export async function seedInventoryCategories(prisma: PrismaClient) {
  let created = 0
  for (const name of INVENTORY_CATEGORIES) {
    // Unicité insensible à la casse côté service : on ne recrée pas « literie » si « Literie » existe.
    const existing = await prisma.inventoryCategory.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } })
    if (existing) continue
    await prisma.inventoryCategory.create({ data: { name } })
    created += 1
  }
  console.log(`✅ Catégories d'inventaire : ${created} créée(s), ${INVENTORY_CATEGORIES.length - created} déjà présente(s).`)
}

// Lancement seul, sur une base déjà en service : npm run db:seed:inventory
async function main() {
  config()
  const sslDisabled = process.env.DATABASE_SSL === 'false' || process.env.DATABASE_URL?.includes('localhost')
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: sslDisabled ? false : { rejectUnauthorized: false },
  })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })
  try {
    await seedInventoryCategories(prisma)
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

if (process.argv[1] && /seedInventoryCategories/.test(process.argv[1])) {
  main().catch((err) => { console.error(err); process.exit(1) })
}
