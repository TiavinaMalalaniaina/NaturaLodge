import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { config } from 'dotenv'
import { INVENTORY_CATEGORIES, seedInventoryCategories } from './seedInventoryCategories'

type Category = (typeof INVENTORY_CATEGORIES)[number]

interface DemoVariant { name: string; quantity: number; minStock?: number; unitCost?: number }
interface DemoItem {
  name:      string
  category:  Category
  unit?:     string
  quantity?: number
  minStock?: number
  unitCost?: number
  inactive?: boolean
  variants?: DemoVariant[]
}

// Assez d'articles pour plusieurs pages (20 par page), dont certains sous le seuil (« à acheter »),
// avec variantes, et deux désactivés.
const DEMO_ITEMS: DemoItem[] = [
  { name: 'Drap 2 places', category: 'Literie', unitCost: 45_000, minStock: 10, variants: [
    { name: 'blanc', quantity: 24, minStock: 12 }, { name: 'beige', quantity: 8, minStock: 10 }, { name: 'rouge', quantity: 4 },
  ] },
  { name: 'Drap 1 place', category: 'Literie', unitCost: 32_000, variants: [
    { name: 'blanc', quantity: 18, minStock: 10 }, { name: 'gris', quantity: 6 },
  ] },
  { name: 'Taie d\'oreiller', category: 'Literie', quantity: 60, minStock: 40, unitCost: 8_000 },
  { name: 'Oreiller', category: 'Literie', quantity: 30, minStock: 20, unitCost: 25_000 },
  { name: 'Couverture polaire', category: 'Literie', quantity: 12, minStock: 15, unitCost: 55_000 },
  { name: 'Couette', category: 'Literie', unitCost: 120_000, variants: [
    { name: '1 place', quantity: 6, minStock: 4 }, { name: '2 places', quantity: 3, minStock: 6 },
  ] },
  { name: 'Protège-matelas', category: 'Literie', quantity: 20, minStock: 12, unitCost: 38_000 },
  { name: 'Moustiquaire', category: 'Literie', quantity: 14, minStock: 16, unitCost: 22_000 },

  { name: 'Serviette de bain', category: 'Linge de bain', unitCost: 28_000, variants: [
    { name: 'blanche', quantity: 40, minStock: 30 }, { name: 'verte', quantity: 12, minStock: 15 },
  ] },
  { name: 'Serviette de main', category: 'Linge de bain', quantity: 45, minStock: 30, unitCost: 12_000 },
  { name: 'Tapis de bain', category: 'Linge de bain', quantity: 16, minStock: 12, unitCost: 15_000 },
  { name: 'Peignoir', category: 'Linge de bain', quantity: 8, minStock: 10, unitCost: 75_000 },
  { name: 'Serviette de plage', category: 'Linge de bain', quantity: 20, minStock: 10, unitCost: 30_000 },

  { name: 'Assiette plate', category: 'Vaisselle et couverts', quantity: 80, minStock: 60, unitCost: 9_000 },
  { name: 'Assiette creuse', category: 'Vaisselle et couverts', quantity: 50, minStock: 40, unitCost: 9_500 },
  { name: 'Verre à eau', category: 'Vaisselle et couverts', quantity: 35, minStock: 50, unitCost: 4_500 },
  { name: 'Tasse à café', category: 'Vaisselle et couverts', quantity: 40, minStock: 30, unitCost: 6_000 },
  { name: 'Fourchette', category: 'Vaisselle et couverts', quantity: 90, minStock: 60, unitCost: 2_500 },
  { name: 'Couteau', category: 'Vaisselle et couverts', quantity: 85, minStock: 60, unitCost: 3_000 },
  { name: 'Cuillère', category: 'Vaisselle et couverts', quantity: 70, minStock: 60, unitCost: 2_500 },
  { name: 'Carafe', category: 'Vaisselle et couverts', quantity: 6, minStock: 10, unitCost: 18_000 },

  { name: 'Marmite', category: 'Cuisine', quantity: 5, minStock: 3, unitCost: 85_000 },
  { name: 'Poêle', category: 'Cuisine', quantity: 4, minStock: 4, unitCost: 60_000 },
  { name: 'Riz', category: 'Cuisine', unit: 'kg', quantity: 18, minStock: 25, unitCost: 3_800 },
  { name: 'Huile', category: 'Cuisine', unit: 'litre', quantity: 12, minStock: 10, unitCost: 9_500 },
  { name: 'Café moulu', category: 'Cuisine', unit: 'kg', quantity: 2, minStock: 5, unitCost: 28_000 },
  { name: 'Sucre', category: 'Cuisine', unit: 'kg', quantity: 15, minStock: 10, unitCost: 4_200 },

  { name: 'Savon', category: 'Produits d\'accueil', quantity: 150, minStock: 100, unitCost: 1_200 },
  { name: 'Shampoing', category: 'Produits d\'accueil', quantity: 60, minStock: 80, unitCost: 2_000 },
  { name: 'Papier toilette', category: 'Produits d\'accueil', unit: 'rouleau', quantity: 200, minStock: 120, unitCost: 900 },
  { name: 'Bouteille d\'eau', category: 'Produits d\'accueil', unit: 'bouteille', quantity: 96, minStock: 48, unitCost: 1_500 },
  { name: 'Kit dentaire', category: 'Produits d\'accueil', quantity: 25, minStock: 40, unitCost: 1_800 },

  { name: 'Eau de Javel', category: 'Entretien et ménage', unit: 'litre', quantity: 20, minStock: 15, unitCost: 3_500 },
  { name: 'Détergent sol', category: 'Entretien et ménage', unit: 'litre', quantity: 6, minStock: 10, unitCost: 7_000 },
  { name: 'Lessive', category: 'Entretien et ménage', unit: 'kg', quantity: 25, minStock: 20, unitCost: 6_500 },
  { name: 'Sac poubelle', category: 'Entretien et ménage', unit: 'rouleau', quantity: 12, minStock: 10, unitCost: 4_000 },
  { name: 'Balai', category: 'Entretien et ménage', quantity: 6, minStock: 4, unitCost: 12_000 },
  { name: 'Serpillière', category: 'Entretien et ménage', quantity: 3, minStock: 6, unitCost: 5_000 },

  { name: 'Ampoule LED', category: 'Énergie et eau', unitCost: 6_000, variants: [
    { name: 'E27', quantity: 22, minStock: 15 }, { name: 'E14', quantity: 5, minStock: 10 },
  ] },
  { name: 'Gaz butane', category: 'Énergie et eau', unit: 'bouteille', quantity: 2, minStock: 3, unitCost: 75_000 },
  { name: 'Pile AA', category: 'Énergie et eau', quantity: 30, minStock: 20, unitCost: 1_500 },
  { name: 'Bougie', category: 'Énergie et eau', quantity: 40, minStock: 30, unitCost: 800 },

  { name: 'Ruban adhésif', category: 'Quincaillerie et bricolage', quantity: 8, minStock: 5, unitCost: 3_000 },
  { name: 'Vis assorties', category: 'Quincaillerie et bricolage', unit: 'boîte', quantity: 3, minStock: 2, unitCost: 10_000 },
  { name: 'Joint de robinet', category: 'Quincaillerie et bricolage', quantity: 4, minStock: 10, unitCost: 1_000 },

  { name: 'Cintre', category: 'Mobilier et équipements de chambre', quantity: 120, minStock: 80, unitCost: 1_500 },
  { name: 'Lampe de chevet', category: 'Mobilier et équipements de chambre', quantity: 10, minStock: 4, unitCost: 45_000 },
  { name: 'Télécommande TV', category: 'Mobilier et équipements de chambre', quantity: 2, minStock: 3, unitCost: 20_000 },
  { name: 'Ventilateur', category: 'Mobilier et équipements de chambre', quantity: 6, unitCost: 95_000 },
  { name: 'Ancien téléviseur', category: 'Mobilier et équipements de chambre', quantity: 0, inactive: true },

  { name: 'Transat', category: 'Loisirs et extérieur', quantity: 12, minStock: 10, unitCost: 150_000 },
  { name: 'Parasol', category: 'Loisirs et extérieur', quantity: 5, minStock: 6, unitCost: 110_000 },
  { name: 'Jeu de cartes', category: 'Loisirs et extérieur', quantity: 6, unitCost: 8_000 },
  { name: 'Kayak gonflable', category: 'Loisirs et extérieur', quantity: 0, inactive: true },
]

const DAY = 24 * 60 * 60 * 1000
const INITIAL_AT = () => new Date(Date.now() - 30 * DAY)

// Rejouable : un article racine déjà présent (même nom, casse ignorée) est laissé tel quel.
// Chaque quantité de départ passe par un mouvement INITIAL, pour garder quantité = somme des deltas.
export async function seedInventoryDemo(prisma: PrismaClient) {
  if (process.env.APP_ENV === 'production') {
    throw new Error('seedInventoryDemo est interdit en production')
  }
  const categories = await prisma.inventoryCategory.findMany({ select: { id: true, name: true } })
  const categoryId = new Map(categories.map(c => [c.name, c.id]))

  let created = 0
  for (const item of DEMO_ITEMS) {
    const existing = await prisma.inventoryItem.findFirst({
      where: { parentId: null, name: { equals: item.name, mode: 'insensitive' } }, select: { id: true },
    })
    if (existing) continue
    const catId = categoryId.get(item.category)
    if (!catId) throw new Error(`Catégorie d'inventaire absente : ${item.category}`)

    await prisma.$transaction(async (tx) => {
      const hasVariants = !!item.variants?.length
      const quantity = hasVariants ? 0 : (item.quantity ?? 0)
      const root = await tx.inventoryItem.create({ data: {
        name: item.name, categoryId: catId, unit: item.unit ?? 'pièce', quantity,
        minStock: item.minStock ?? null, unitCost: item.unitCost ?? null, isActive: !item.inactive,
      } })
      if (quantity > 0) {
        await tx.inventoryMovement.create({ data: { type: 'INITIAL', itemId: root.id, delta: quantity, quantityAfter: quantity, unitCost: root.unitCost, createdAt: INITIAL_AT() } })
      }
      for (const v of item.variants ?? []) {
        const variant = await tx.inventoryItem.create({ data: {
          parentId: root.id, name: v.name, categoryId: catId, unit: root.unit, quantity: v.quantity,
          minStock: v.minStock ?? null, unitCost: v.unitCost ?? null,
        } })
        if (v.quantity > 0) {
          await tx.inventoryMovement.create({ data: { type: 'INITIAL', itemId: variant.id, delta: v.quantity, quantityAfter: v.quantity, unitCost: v.unitCost ?? root.unitCost, createdAt: INITIAL_AT() } })
        }
      }
    })
    created += 1
  }
  console.log(`✅ Articles d'inventaire de démo : ${created} créé(s), ${DEMO_ITEMS.length - created} déjà présent(s).`)
}

const countNumber = (date: Date, seq: number) => {
  const year = new Intl.DateTimeFormat('en', { timeZone: 'Indian/Antananarivo', year: 'numeric' }).format(date)
  return `INV-${year}-${String(seq).padStart(4, '0')}`
}

const COUNT_NOTES = ['Taché, mis de côté', 'Introuvable en réserve', 'Cassé pendant le service', 'Retrouvé en chambre']

// Deux inventaires, seulement si la base n'en a aucun : un validé il y a une semaine (écarts passés en
// ADJUSTMENT comme le ferait inventoryCount.service.ts: validate), puis un en cours à moitié compté,
// à terminer et valider depuis l'application. Écarts déterministes, pour un rendu reproductible.
export async function seedInventoryCountsDemo(prisma: PrismaClient) {
  if (process.env.APP_ENV === 'production') {
    throw new Error('seedInventoryCountsDemo est interdit en production')
  }
  if (await prisma.inventoryCount.count()) {
    console.log('✅ Inventaires de démo : déjà présents, ignorés.')
    return
  }
  const manager = await prisma.user.findFirst({ where: { role: { name: 'MANAGER' } }, select: { id: true } })
  const counter = await prisma.user.findFirst({ where: { role: { name: { in: ['GERANT', 'HOUSEKEEPING'] } } }, select: { id: true } })
  const latest = await prisma.inventoryMovement.findFirst({ orderBy: { createdAt: 'desc' }, select: { createdAt: true } })
  // Jamais avant le dernier mouvement existant : le journal doit rester dans l'ordre des quantités.
  const validatedAt = new Date(Math.max(Date.now() - 7 * DAY, (latest?.createdAt.getTime() ?? 0) + 60_000))
  const openedAt = new Date(validatedAt.getTime() - 3 * 60 * 60 * 1000)

  const movable = () => prisma.inventoryItem.findMany({
    where: { isActive: true, OR: [{ parentId: { not: null } }, { variants: { none: { isActive: true } } }] },
    select: { id: true, quantity: true }, orderBy: [{ categoryId: 'asc' }, { name: 'asc' }],
  })

  const items = await movable()
  if (!items.length) return

  await prisma.$transaction(async (tx) => {
    const count = await tx.inventoryCount.create({ data: {
      number: countNumber(validatedAt, 1), status: 'VALIDATED', createdById: manager?.id, validatedById: manager?.id,
      createdAt: openedAt, validatedAt,
    } })
    for (const [i, item] of items.entries()) {
      const gap = i % 5 === 0 ? -((i % 3) + 1) : i % 11 === 0 ? 1 : 0
      const countedQty = Math.max(0, item.quantity + gap)
      const adjustment = countedQty - item.quantity
      await tx.inventoryCountLine.create({ data: {
        countId: count.id, itemId: item.id, expectedQty: item.quantity, countedQty,
        countedById: counter?.id ?? manager?.id, countedAt: openedAt,
        note: adjustment ? COUNT_NOTES[i % COUNT_NOTES.length] : '',
        quantityAtValidation: item.quantity, adjustment,
      } })
      if (adjustment) {
        await tx.inventoryItem.update({ where: { id: item.id }, data: { quantity: countedQty } })
        await tx.inventoryMovement.create({ data: {
          type: 'ADJUSTMENT', itemId: item.id, delta: adjustment, quantityAfter: countedQty,
          createdById: manager?.id, countId: count.id, createdAt: validatedAt,
        } })
      }
    }
  }, { timeout: 60_000 })

  const now = new Date()
  const current = await movable()
  await prisma.$transaction(async (tx) => {
    const count = await tx.inventoryCount.create({ data: {
      number: countNumber(now, countNumber(now, 0) === countNumber(validatedAt, 0) ? 2 : 1),
      createdById: manager?.id, createdAt: now,
    } })
    const countedUpTo = Math.ceil(current.length * 0.6)
    for (const [i, item] of current.entries()) {
      const counted = i < countedUpTo
      const gap = i % 4 === 0 ? -((i % 2) + 1) : 0
      await tx.inventoryCountLine.create({ data: {
        countId: count.id, itemId: item.id, expectedQty: item.quantity,
        ...(counted ? {
          countedQty: Math.max(0, item.quantity + gap), countedById: counter?.id ?? manager?.id, countedAt: now,
          note: gap ? COUNT_NOTES[(i + 1) % COUNT_NOTES.length] : '',
        } : {}),
      } })
    }
  }, { timeout: 60_000 })

  console.log(`✅ Inventaires de démo : 1 validé (${items.length} lignes), 1 en cours (${current.length} lignes, 60 % comptées).`)
}

// Lancement seul, sur une base de démo déjà en service : npm run db:seed:inventory-demo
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
    await seedInventoryDemo(prisma)
    await seedInventoryCountsDemo(prisma)
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

if (process.argv[1] && /seedInventoryDemo/.test(process.argv[1])) {
  main().catch((err) => { console.error(err); process.exit(1) })
}
