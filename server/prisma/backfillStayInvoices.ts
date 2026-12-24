import { config } from 'dotenv'
config()

import { prisma } from '../src/lib/prisma'
import { ensureStayInvoice } from '../src/services/invoice.service'

// À lancer UNE FOIS après la migration `hotel_settings`, une fois le taux de TVA par défaut réglé
// (écran Réglages) : crée le brouillon de facture des réservations en cours ou à venir qui n'en ont
// pas encore (créées avant la création automatique). Leurs acomptes déjà émis ne sont pas touchés :
// ils seront déduits au visa du check-out. Idempotent : ensureStayInvoice ne crée rien si la
// réservation a déjà une facture de séjour ouverte.

async function main() {
  const bookings = await prisma.booking.findMany({
    where:  {
      status:   { in: ['AWAITING', 'CONFIRMED', 'CHECKED_IN'] },
      invoices: { none: { kind: 'STANDARD', status: { notIn: ['CANCELLED', 'REFUNDED'] } } },
    },
    select: { id: true },
  })

  for (const booking of bookings) {
    await prisma.$transaction(tx => ensureStayInvoice(tx, booking.id))
  }

  console.log({ created: bookings.length })
}

main().catch(e => { console.error(e); process.exit(1) }).finally(() => prisma.$disconnect())
