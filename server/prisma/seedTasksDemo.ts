import { Prisma, PrismaClient, TaskEventType } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { Pool } from 'pg'
import { config } from 'dotenv'
import { businessDateOf, businessDayBounds, toDbDate } from '../src/lib/businessDay'

// worker : le maintenancier · team : son rôle · manager : la gérante · absent : non attribuée.
type Target = 'worker' | 'team' | 'manager'

interface DemoTask {
  title:        string
  description?: string
  urgent?:      boolean
  due?:         number            // jours par rapport à aujourd'hui
  time?:        string
  to?:          Target
  room?:        number            // rang de la chambre, par numéro
  createdAgo?:  number            // jours
  state?:       'started' | 'done' | 'doneOnBehalf' | 'cancelled'
  closedAgo?:   number            // jours, 0 = aujourd'hui
  note?:        string            // commentaire de clôture, ou motif d'annulation
  comments?:    { by: 'worker' | 'manager'; text: string }[]
}

// Plus de 20 tâches ouvertes, pour avoir deux pages, et chaque filtre et section représentés.
const DEMO_TASKS: DemoTask[] = [
  { title: 'Réparer la pompe du puits', urgent: true, due: -2, to: 'worker', createdAgo: 4, state: 'started',
    description: 'Elle s\'arrête toute seule après quelques minutes. Vérifier le flotteur et le disjoncteur.',
    comments: [{ by: 'worker', text: 'Le flotteur est cassé, il faut en acheter un.' }, { by: 'manager', text: 'D\'accord, je le commande aujourd\'hui.' }] },
  { title: 'Changer la serrure du portail', due: -1, to: 'worker', createdAgo: 5 },
  { title: 'Déboucher l\'évier de la cuisine', due: -1, to: 'team', createdAgo: 3 },
  { title: 'Relancer le fournisseur de gaz', due: -3, to: 'manager', createdAgo: 6 },

  { title: 'Changer l\'ampoule de la salle de bain', due: 0, time: '14:00', to: 'worker', room: 0, state: 'started', createdAgo: 1 },
  { title: 'Réparer la chasse d\'eau', urgent: true, due: 0, time: '11:00', to: 'worker', room: 1, description: 'Le client arrive cet après-midi.' },
  { title: 'Préparer les kayaks', due: 0, to: 'team', description: 'Quatre kayaks et six gilets.' },
  { title: 'Arroser le potager', due: 0, to: 'team' },
  { title: 'Appeler le client de demain pour l\'heure d\'arrivée', due: 0, time: '17:00', to: 'manager' },
  { title: 'Vérifier les extincteurs', due: 0, createdAgo: 2 },

  { title: 'Tailler la haie de l\'entrée', due: 1, to: 'worker', createdAgo: 1 },
  { title: 'Nettoyer les gouttières', due: 1, time: '09:00', to: 'team' },
  { title: 'Refaire le joint de la douche', due: 2, to: 'worker', room: 2 },
  { title: 'Faire la liste des achats de la semaine', due: 2, to: 'manager' },
  { title: 'Réviser le groupe électrogène', due: 4, to: 'worker', description: 'Vidange, filtre à air et essai de 15 minutes.' },
  { title: 'Repeindre le banc de la terrasse', due: 6, to: 'team' },
  { title: 'Vérifier les moustiquaires de toutes les chambres', due: 7 },
  { title: 'Contrôler le niveau de la citerne', due: 10, to: 'worker' },

  { title: 'Ranger la réserve à outils', to: 'worker', createdAgo: 8 },
  { title: 'Trier les vieilles clés', to: 'team', createdAgo: 12 },
  { title: 'Demander un devis pour les panneaux solaires', to: 'manager', createdAgo: 9 },
  { title: 'Remplacer le miroir fendu', room: 3, createdAgo: 2 },
  { title: 'Fabriquer une étagère pour la buanderie', createdAgo: 15 },

  { title: 'Vider les poubelles', due: 0, to: 'worker', createdAgo: 1, state: 'done', closedAgo: 0 },
  { title: 'Remettre l\'eau chaude', urgent: true, due: 0, to: 'worker', room: 1, createdAgo: 1, state: 'done', closedAgo: 0, note: 'Disjoncteur remis, à surveiller.' },
  { title: 'Balayer la terrasse', due: 0, to: 'team', createdAgo: 1, state: 'doneOnBehalf', closedAgo: 0 },
  { title: 'Réparer le ventilateur', due: -3, to: 'worker', room: 4, createdAgo: 5, state: 'done', closedAgo: 3, note: 'Condensateur remplacé.' },
  { title: 'Couper le bois', due: -5, to: 'team', createdAgo: 7, state: 'done', closedAgo: 5 },
  { title: 'Payer la facture d\'électricité', due: -6, to: 'manager', createdAgo: 10, state: 'doneOnBehalf', closedAgo: 7 },
  { title: 'Installer la guirlande du jardin', due: -4, to: 'worker', createdAgo: 9, state: 'cancelled', closedAgo: 5, note: 'Événement reporté.' },
  { title: 'Louer un véhicule pour l\'excursion', due: -8, to: 'manager', createdAgo: 14, state: 'cancelled', closedAgo: 9, note: 'Le client a annulé.' },
]

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

// Identifiants fixes, au format cuid : on retrouve, réinitialise et supprime ces tâches sans toucher aux vraies.
const DEMO_ID_PREFIX = 'cdemotache'
const demoId = (index: number) => `${DEMO_ID_PREFIX}${String(index + 1).padStart(15, '0')}`
const DEMO_WHERE: Prisma.TaskWhereInput = { id: { startsWith: DEMO_ID_PREFIX } }

const HISTORIC_ROLES = ['ADMIN', 'MANAGER', 'GERANT', 'HOUSEKEEPING']

// Le rôle du maintenancier est créé à la main, sous un nom inconnu d'ici : rôle dont le nom commence
// par « mainten », sinon premier rôle hors seed qui a tasks.view, sinon HOUSEKEEPING.
async function findPeople(prisma: PrismaClient) {
  const roles = await prisma.role.findMany({
    where:   { rolePerms: { some: { permission: { key: 'tasks.view' } } } },
    include: { users: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } } },
    orderBy: { name: 'asc' },
  })
  const role = (name: string) => roles.find(r => r.name === name)
  const custom = roles.filter(r => !HISTORIC_ROLES.includes(r.name))
  const team = custom.find(r => /^mainten/i.test(r.name)) ?? custom.find(r => r.users.length > 0) ?? custom[0] ?? role('HOUSEKEEPING')
  const manager = ['GERANT', 'MANAGER', 'ADMIN'].map(name => role(name)?.users[0]).find(Boolean)
  if (!team || !manager) throw new Error('Il faut au moins un compte GERANT, MANAGER ou ADMIN actif et les permissions des tâches (npm run db:migrate).')
  return { team, manager, worker: team.users[0] }
}

export async function removeTasksDemo(prisma: PrismaClient) {
  const { count } = await prisma.task.deleteMany({ where: DEMO_WHERE })
  return count
}

// `reset` : repart de zéro, avec des échéances recalculées à partir d'aujourd'hui. Sinon, des tâches de
// démo déjà présentes sont laissées telles quelles.
export async function seedTasksDemo(prisma: PrismaClient, { reset = false } = {}) {
  if (process.env.APP_ENV === 'production') throw new Error('seedTasksDemo est interdit en production')
  if (!reset && await prisma.task.count({ where: DEMO_WHERE })) {
    console.log('✅ Tâches de démo : déjà présentes, ignorées.')
    return
  }

  const { team, manager, worker } = await findPeople(prisma)
  const rooms = await prisma.room.findMany({ select: { id: true }, orderBy: { number: 'asc' }, take: 5 })
  const now = Date.now()
  const today = toDbDate(businessDateOf(new Date(now))).getTime()
  const startOfToday = businessDayBounds(businessDateOf(new Date(now))).start.getTime()

  const tasks: Prisma.TaskCreateManyInput[] = []
  const events: Prisma.TaskEventCreateManyInput[] = []

  DEMO_TASKS.forEach((demo, index) => {
    const id = demoId(index)
    // Sans compte pour le maintenancier, ses tâches vont à son rôle et la gérante les termine.
    const to = demo.to === 'worker' && !worker ? 'team' : demo.to
    const assignee = to === 'worker' ? worker : to === 'manager' ? manager : undefined
    const closedByWorker = demo.state === 'done' && !!worker
    const started = demo.state === 'started' && to === 'worker'
    // Créées à une minute d'écart : l'ordre des listes reste stable.
    const createdAt = new Date(now - (demo.createdAgo ?? 0) * DAY - (DEMO_TASKS.length - index) * 60_000)
    const closedAt = new Date(Math.max(now - (demo.closedAgo ?? 0) * DAY - 5 * 60_000, demo.closedAgo ? 0 : startOfToday))
    const done = demo.state === 'done' || demo.state === 'doneOnBehalf'
    const cancelled = demo.state === 'cancelled'

    let lastAt = createdAt.getTime()
    const event = (type: TaskEventType, authorId: string, extra: { comment?: string; details?: Prisma.InputJsonValue } = {}, at = lastAt + 1000) => {
      lastAt = at
      events.push({ taskId: id, type, authorId, createdAt: new Date(at), ...extra })
    }

    event('CREATED', manager.id, { details: { to: assignee?.name ?? (to === 'team' ? team.name : null) } }, lastAt)
    if (started) event('STARTED', worker!.id)
    const startedAt = started ? new Date(lastAt) : null
    for (const c of demo.comments ?? []) event('COMMENT', (c.by === 'worker' ? worker ?? manager : manager).id, { comment: c.text })
    if (done) {
      const author = closedByWorker ? worker! : manager
      event('COMPLETED', author.id, { comment: demo.note ?? '', details: { onBehalf: !closedByWorker && to !== 'manager' && !!to } }, closedAt.getTime())
    }
    if (cancelled) event('CANCELLED', manager.id, { comment: demo.note ?? '' }, closedAt.getTime())

    tasks.push({
      id, title: demo.title, description: demo.description ?? '', priority: demo.urgent ? 'URGENT' : 'NORMAL',
      status: done ? 'DONE' : cancelled ? 'CANCELLED' : started ? 'IN_PROGRESS' : 'TODO',
      dueDate: demo.due === undefined ? null : new Date(today + demo.due * DAY), dueTime: demo.time ?? null,
      // Une tâche d'équipe terminée par un de ses membres lui est attribuée, comme dans task.service.ts.
      assigneeId: assignee?.id ?? (to === 'team' && closedByWorker ? worker!.id : null),
      assignedRoleId: to === 'team' ? team.id : null,
      roomId: demo.room === undefined ? null : rooms[demo.room]?.id ?? null,
      createdById: manager.id, startedAt,
      completedAt: done ? closedAt : null, completedById: done ? (closedByWorker ? worker!.id : manager.id) : null,
      cancelledAt: cancelled ? closedAt : null,
      createdAt, updatedAt: new Date(lastAt),
    })
  })

  await prisma.$transaction([
    prisma.task.deleteMany({ where: DEMO_WHERE }),
    prisma.task.createMany({ data: tasks }),
    prisma.taskEvent.createMany({ data: events }),
  ])
  console.log(`✅ Tâches de démo : ${tasks.length} créées par ${manager.name}, pour ${worker ? `${worker.name} (${team.name})` : `le rôle ${team.name}, sans compte actif`}.`)
}

// server/.env peut pointer vers une base distante : refusée, sauf si l'environnement est la préprod.
function assertDemoDatabase() {
  const host = new URL(process.env.DATABASE_URL ?? '').hostname
  if (process.env.APP_ENV === 'production') throw new Error('Tâches de démo interdites en production')
  if (!['localhost', '127.0.0.1', '[::1]', 'db'].includes(host) && process.env.APP_ENV !== 'preprod') {
    throw new Error(`DATABASE_URL pointe vers ${host}, pas vers une base locale : rien n'a été modifié.`)
  }
}

// npm run db:seed:tasks-demo             crée ou remet à neuf les tâches de démo
// npm run db:seed:tasks-demo -- --clean  les supprime
async function main() {
  config()
  assertDemoDatabase()
  const sslDisabled = process.env.DATABASE_SSL === 'false' || process.env.DATABASE_URL?.includes('localhost')
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: sslDisabled ? false : { rejectUnauthorized: false } })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })
  try {
    if (process.argv.includes('--clean')) console.log(`✅ Tâches de démo : ${await removeTasksDemo(prisma)} supprimées.`)
    else await seedTasksDemo(prisma, { reset: true })
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

if (process.argv[1] && /seedTasksDemo/.test(process.argv[1])) {
  main().catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1) })
}
