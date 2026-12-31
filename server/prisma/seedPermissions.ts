import { PrismaClient } from '@prisma/client'

// Catalogue des permissions — une entrée par action logique de l'API, parfois plusieurs routes
// derrière une même clé quand elles partagent toujours le même ensemble de rôles (ex:
// "bookings.manage_rooms" couvre les 5 routes d'ajout/retrait de chambre et de supplément d'une
// réservation). Construit à partir d'un inventaire exhaustif des routes de server/src/routes/*.ts
// (Phase 1 de la feuille de route permissions) — reflète l'état actuel des `authorize(...)`,
// SAUF pour HOUSEKEEPING, dont le périmètre est explicitement resserré à la lecture seule
// (décision Phase 0) : ferme au passage deux routes d'écriture qui n'avaient jusqu'ici aucun
// contrôle de rôle (`POST guests/:id/notes`, `POST bookings/:id/notes`, ouvertes à tout rôle
// authentifié) en les alignant sur ADMIN/MANAGER/GERANT, comme les autres actions du même
// domaine.
//
// `auth.ts` (login, /me) n'a volontairement aucune permission : login est public,
// /me est un accès à ses propres infos, pas une action à autoriser par rôle.
// Noms de rôle (pas l'enum Prisma — Role est désormais une table configurable, voir seedRoles.ts).
// Ces constantes ne servent qu'à amorcer les 4 rôles historiques ; un rôle custom créé plus tard
// via l'écran Permissions démarre sans aucune association et n'a pas besoin d'être connu ici.
const ALL_STAFF: string[]    = ['ADMIN', 'MANAGER', 'GERANT', 'HOUSEKEEPING']
const ADMIN_MANAGER: string[] = ['ADMIN', 'MANAGER']
const FRONT_DESK: string[]    = ['ADMIN', 'MANAGER', 'GERANT']
const ADMIN_ONLY: string[]    = ['ADMIN']

type PermissionSeed = { key: string; domain: string; description: string; roles: string[] }

const PERMISSIONS: PermissionSeed[] = [
  // ── rooms ──
  { key: 'rooms.view',             domain: 'rooms',     description: 'Consulter les chambres, équipements et disponibilité',            roles: ALL_STAFF },
  { key: 'rooms.manage_features',  domain: 'rooms',     description: 'Gérer le catalogue d\'équipements des chambres',                   roles: ADMIN_MANAGER },
  { key: 'rooms.create',           domain: 'rooms',     description: 'Créer une chambre',                                                roles: ADMIN_MANAGER },
  { key: 'rooms.update',           domain: 'rooms',     description: 'Modifier une chambre',                                             roles: FRONT_DESK },
  { key: 'rooms.update_cleaning',  domain: 'rooms',     description: 'Indiquer qu\'une chambre est propre ou à nettoyer',               roles: ALL_STAFF },
  { key: 'rooms.delete',           domain: 'rooms',     description: 'Supprimer une chambre',                                            roles: ADMIN_ONLY },

  // ── room types ──
  { key: 'roomTypes.view',         domain: 'roomTypes', description: 'Consulter les types de chambre',                                   roles: ALL_STAFF },
  { key: 'roomTypes.manage',       domain: 'roomTypes', description: 'Créer, modifier ou supprimer un type de chambre',                   roles: ADMIN_MANAGER },

  // ── invoices ──
  { key: 'invoices.view',            domain: 'invoices', description: 'Consulter les factures',                                          roles: ALL_STAFF },
  { key: 'invoices.generate',        domain: 'invoices', description: 'Générer une facture depuis une réservation',                      roles: FRONT_DESK },
  { key: 'invoices.validate',        domain: 'invoices', description: 'Viser un document (acompte, facture ou avoir) — l\'assigne un numéro et le poste au grand livre', roles: ADMIN_MANAGER },
  { key: 'invoices.update',          domain: 'invoices', description: 'Modifier une facture (notes, échéance, TVA, lignes personnalisées)', roles: ADMIN_MANAGER },
  { key: 'invoices.cancel',          domain: 'invoices', description: 'Annuler une facture',                                             roles: ADMIN_MANAGER },
  { key: 'invoices.delete_draft',    domain: 'invoices', description: 'Supprimer un brouillon jamais visé',                             roles: FRONT_DESK },
  { key: 'invoices.record_payment',  domain: 'invoices', description: 'Enregistrer un paiement',                                         roles: FRONT_DESK },
  { key: 'invoices.void_payment',    domain: 'invoices', description: 'Annuler un paiement',                                             roles: ADMIN_MANAGER },
  { key: 'invoices.overpay',         domain: 'invoices', description: 'Enregistrer un paiement supérieur au reste dû (trop-perçu)',       roles: ADMIN_MANAGER },

  // ── guests ──
  { key: 'guests.view',        domain: 'guests', description: 'Consulter les clients',                                                   roles: ALL_STAFF },
  { key: 'guests.create',      domain: 'guests', description: 'Créer un client',                                                         roles: FRONT_DESK },
  { key: 'guests.update',      domain: 'guests', description: 'Modifier un client',                                                      roles: FRONT_DESK },
  { key: 'guests.delete',      domain: 'guests', description: 'Supprimer un client',                                                     roles: ADMIN_ONLY },
  { key: 'guests.add_note',    domain: 'guests', description: 'Ajouter une note à un client',                                            roles: FRONT_DESK },
  { key: 'guests.delete_note', domain: 'guests', description: 'Supprimer une note client',                                               roles: ADMIN_MANAGER },

  // ── bookings ──
  { key: 'bookings.view',          domain: 'bookings', description: 'Consulter les réservations',                                        roles: ALL_STAFF },
  { key: 'bookings.create',        domain: 'bookings', description: 'Créer une réservation',                                             roles: FRONT_DESK },
  { key: 'bookings.update_status', domain: 'bookings', description: 'Changer le statut d\'une réservation (confirmer, check-in/out, annuler)', roles: FRONT_DESK },
  { key: 'bookings.close',         domain: 'bookings', description: 'Clôturer définitivement une réservation terminée et payée',            roles: ADMIN_MANAGER },
  { key: 'bookings.checkout_unpaid',       domain: 'bookings', description: 'Check-outer une réservation impayée ou partiellement payée',         roles: ADMIN_MANAGER },
  { key: 'bookings.modify_after_checkout', domain: 'bookings', description: 'Modifier (réassigner, chambres, suppléments) une réservation déjà check-outée mais pas encore clôturée', roles: ADMIN_MANAGER },
  { key: 'bookings.reassign',      domain: 'bookings', description: 'Réassigner la chambre d\'une réservation',                          roles: FRONT_DESK },
  { key: 'bookings.manage_rooms',  domain: 'bookings', description: 'Ajouter/retirer une chambre ou un supplément sur une réservation',   roles: FRONT_DESK },
  { key: 'bookings.delete',        domain: 'bookings', description: 'Supprimer une réservation',                                         roles: ADMIN_MANAGER },
  { key: 'bookings.add_note',      domain: 'bookings', description: 'Ajouter une note à une réservation',                                roles: FRONT_DESK },
  { key: 'bookings.delete_note',   domain: 'bookings', description: 'Supprimer une note de réservation',                                 roles: ADMIN_MANAGER },

  // ── website requests ──
  { key: 'websiteRequests.view',   domain: 'websiteRequests', description: 'Consulter les demandes du site (coordonnées clients, preuves de paiement) et en recevoir les notifications', roles: FRONT_DESK },

  // ── staff ── (déjà restreint ADMIN/MANAGER aujourd'hui, HOUSEKEEPING n'y gagne pas d'accès en lecture)
  { key: 'staff.view',             domain: 'staff', description: 'Consulter l\'annuaire du personnel',                                   roles: ADMIN_MANAGER },
  { key: 'staff.create',           domain: 'staff', description: 'Créer un compte staff',                                                roles: ADMIN_ONLY },
  { key: 'staff.update',           domain: 'staff', description: 'Modifier un compte staff',                                             roles: ADMIN_MANAGER },
  { key: 'staff.manage_password',  domain: 'staff', description: 'Réinitialiser le mot de passe d\'un membre du personnel',               roles: ADMIN_ONLY },
  { key: 'staff.assign_role',      domain: 'staff', description: 'Modifier le rôle ou le statut d\'un membre du personnel',                roles: ADMIN_ONLY },
  { key: 'staff.delete',           domain: 'staff', description: 'Supprimer un compte staff',                                            roles: ADMIN_ONLY },

  // ── extras ──
  { key: 'extras.view',   domain: 'extras', description: 'Consulter le catalogue de suppléments',                                        roles: ALL_STAFF },
  { key: 'extras.manage', domain: 'extras', description: 'Créer, modifier ou supprimer un supplément',                                   roles: ADMIN_MANAGER },

  // ── payments ──
  { key: 'payments.view', domain: 'payments', description: 'Consulter l\'historique des paiements',                                      roles: ALL_STAFF },

  // ── ledger / trésorerie ── (rapports déjà restreints ADMIN/MANAGER aujourd'hui)
  { key: 'ledger.view_cash_accounts',  domain: 'ledger', description: 'Consulter les comptes de trésorerie et leur solde',                roles: FRONT_DESK },
  { key: 'ledger.access_all_accounts', domain: 'ledger', description: 'Voir tous les comptes de trésorerie et transférer sans restriction de compte', roles: ADMIN_MANAGER },
  { key: 'ledger.view_reports',        domain: 'ledger', description: 'Consulter relevés, résumé, bilan, compte de résultat, export CSV', roles: ADMIN_MANAGER },
  { key: 'kpi.manage_target',          domain: 'ledger', description: 'Définir l\'objectif d\'occupation mensuel affiché sur le dashboard KPI', roles: ADMIN_MANAGER },
  // ── settings ──
  { key: 'settings.manage',            domain: 'settings', description: 'Modifier les réglages de l\'hôtel (taux de TVA par défaut des factures)', roles: ADMIN_ONLY },
  { key: 'ledger.transfer',            domain: 'ledger', description: 'Effectuer un virement entre comptes de trésorerie',                roles: ADMIN_MANAGER },
  { key: 'ledger.contribute',          domain: 'ledger', description: 'Enregistrer un apport externe (capital propriétaire...)',          roles: ADMIN_MANAGER },
  { key: 'ledger.manage_accounts',     domain: 'ledger', description: 'Créer, modifier un compte du plan comptable et gérer les accès trésorerie', roles: ADMIN_ONLY },

  // ── expenses ──
  { key: 'expenses.view',   domain: 'expenses', description: 'Consulter les dépenses',                                                   roles: ALL_STAFF },
  { key: 'expenses.view_all_accounts', domain: 'expenses', description: 'Voir les dépenses payées depuis toutes les trésoreries, y compris celles qui ne sont pas visibles pour le rôle', roles: ADMIN_MANAGER },
  { key: 'expenses.create', domain: 'expenses', description: 'Enregistrer une dépense',                                                  roles: ADMIN_MANAGER },
  { key: 'expenses.void',   domain: 'expenses', description: 'Annuler une dépense enregistrée (écriture inverse, motif obligatoire)',         roles: ADMIN_MANAGER },
  { key: 'expenses.manage_categories', domain: 'expenses', description: 'Créer, modifier ou désactiver une catégorie de dépense',        roles: ADMIN_ONLY },

  // ── inventory ── (migration 20261120100000_inventory)
  { key: 'inventory.view',           domain: 'inventory', description: 'Consulter les articles de l\'inventaire, leurs quantités et le journal des mouvements', roles: ALL_STAFF },
  { key: 'inventory.record_usage',   domain: 'inventory', description: 'Déclarer une consommation ou une casse',                                  roles: ALL_STAFF },
  { key: 'inventory.receive',        domain: 'inventory', description: 'Enregistrer une entrée d\'achat dans l\'inventaire',                     roles: FRONT_DESK },
  { key: 'inventory.dispose',        domain: 'inventory', description: 'Déclarer une perte ou une mise au rebut',                                 roles: ADMIN_MANAGER },
  { key: 'inventory.manage_catalog', domain: 'inventory', description: 'Gérer les catégories, articles, variantes et seuils de l\'inventaire',    roles: ADMIN_MANAGER },
  { key: 'inventory.view_value',     domain: 'inventory', description: 'Voir les coûts et la valeur de l\'inventaire',                            roles: ADMIN_MANAGER },
  // (migration 20261120110000_inventory_counts)
  { key: 'inventory.count',          domain: 'inventory', description: 'Saisir des quantités comptées dans un inventaire en cours',               roles: ALL_STAFF },
  { key: 'inventory.validate_count', domain: 'inventory', description: 'Ouvrir, valider ou annuler un inventaire',                                  roles: ADMIN_MANAGER },

  // ── cash (clôtures de caisse, docs/conception/CAISSES.md) ──
  { key: 'cash.count',                      domain: 'cash', description: 'Ouvrir, compter et soumettre la clôture d\'une caisse visible',              roles: FRONT_DESK },
  { key: 'cash.view_expected_before_count', domain: 'cash', description: 'Voir le solde théorique avant d\'avoir compté (lève le comptage à l\'aveugle)', roles: ADMIN_MANAGER },
  { key: 'cash.validate',                   domain: 'cash', description: 'Valider une clôture de caisse ou demander un recomptage',                  roles: ADMIN_MANAGER },
  { key: 'cash.view_reports',               domain: 'cash', description: 'Consulter le rapport journalier des caisses et l\'historique importé',     roles: ADMIN_MANAGER },

  // ── tasks (docs/conception/TACHES_LOT1.md) ──
  // La migration 20261229100000_tasks donne tasks.view à tous les rôles présents en base, y compris ceux créés à la main.
  { key: 'tasks.view',     domain: 'tasks', description: 'Voir ses tâches et celles de son rôle, les prendre, les terminer et les commenter',            roles: ALL_STAFF },
  { key: 'tasks.view_all', domain: 'tasks', description: 'Voir les tâches de tout le personnel',                                                       roles: FRONT_DESK },
  { key: 'tasks.manage',   domain: 'tasks', description: 'Créer, attribuer, modifier et annuler des tâches, les terminer à la place d\'un employé',      roles: FRONT_DESK },
  { key: 'tasks.manage_templates', domain: 'tasks', description: 'Gérer les tâches récurrentes',                                                     roles: ADMIN_MANAGER },

  // ── audit ──
  { key: 'auditLogs.view', domain: 'auditLogs', description: 'Consulter le journal d\'audit',                                            roles: ADMIN_ONLY },

  // ── permissions (Phase 3) ──
  { key: 'permissions.manage', domain: 'permissions', description: 'Consulter et modifier la matrice de permissions', roles: ADMIN_ONLY },
]

// Idempotent et non destructif : upsert le catalogue (clé/domaine/description), puis n'AJOUTE que
// les associations rôle×permission manquantes (`skipDuplicates`) sans jamais en retirer. Une
// customisation faite plus tard via un futur écran d'administration (Phase 3) doit survivre à un
// reseed — même leçon que seedChartOfAccounts.ts avec la dérive des noms de comptes.
export async function seedPermissions(prisma: PrismaClient) {
  // Doit tourner après seedRoles() : résout chaque nom de rôle littéral ci-dessus vers son id réel.
  const roles = await prisma.role.findMany({ select: { id: true, name: true } })
  const roleIdByName = new Map(roles.map(r => [r.name, r.id]))

  let linkCount = 0
  for (const p of PERMISSIONS) {
    const permission = await prisma.permission.upsert({
      where:  { key: p.key },
      update: { domain: p.domain, description: p.description },
      create: { key: p.key, domain: p.domain, description: p.description },
    })
    const roleIds = p.roles.map(name => roleIdByName.get(name)).filter((id): id is string => !!id)
    if (roleIds.length > 0) {
      const result = await prisma.rolePermission.createMany({
        data: roleIds.map(roleId => ({ roleId, permissionId: permission.id })),
        skipDuplicates: true,
      })
      linkCount += result.count
    }
  }
  console.log(`✅ Permissions : ${PERMISSIONS.length} clés (${linkCount} nouvelles associations rôle×permission).`)
}
