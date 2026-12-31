# Référence de l'API

Base : `/api`. Corps et réponses en JSON, sauf mention contraire. Les montants sont des entiers en ariary (Ar). Les énumérations sont en MAJUSCULES côté serveur ; le client les normalise en minuscules.

Conventions :

- **Auth** : `JWT` = jeton Bearer du personnel ; `Cookie` = session client du site ; `—` = publique.
- **Permission** : clé vérifiée par `can()`. Une permission indiquée au niveau d'un routeur s'applique à toutes ses routes.
- Erreurs : `{ "error": string | objet Zod aplati, "details"?: … }`. Codes dans [BACKEND.md](BACKEND.md#gestion-des-erreurs).
- La source de vérité reste le code : `server/src/routes/*.ts` pour les chemins et permissions, `server/src/validation/*.schema.ts` pour les corps et paramètres acceptés.

## Supervision (hors `/api`)

| Méthode | Chemin | Auth | Rôle |
| --- | --- | --- | --- |
| GET | `/health` | — | Statut, version, environnement |
| GET | `/metrics` | — | Métriques Prometheus. **Réseau interne uniquement** |

## Authentification du personnel — `/api/auth`

| Méthode | Chemin | Auth | Rôle |
| --- | --- | --- | --- |
| POST | `/login` | — | `{ username, password }` → `{ token, user, requiresPasswordChange }`. 403 : compte désactivé. 429 : 8 échecs en 15 minutes |
| GET | `/me` | JWT | Utilisateur courant et ses permissions |
| PATCH | `/me` | JWT | Modifie son nom et son email |
| POST | `/me/password` | JWT | Change son mot de passe (`currentPassword`, `newPassword`). Ferme les autres sessions et renvoie un nouveau `token` |
| PATCH | `/reset-password` | — | Nouveau mot de passe avec jeton de réinitialisation (première connexion, réinitialisation) |
| GET | `/verify-reset-token` | — | Validité d'un jeton de réinitialisation |

## Réservations — `/api/bookings` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/` | `bookings.view` | Liste paginée : `search`, `status`, `sort` (`arrival`, `departure`, `createdAt`, `totalAmount`), `order`. Sans `status` ni `search`, exclut `CANCELLED`, `CHECKED_OUT_PAID` et `CLOSED` |
| GET | `/:id` | `bookings.view` | Détail, avec `effectiveStatus` calculé |
| POST | `/` | `bookings.create` | Création : client, chambres, dates, suppléments. Crée aussi le brouillon de facture |
| PATCH | `/:id/status` | `bookings.update_status` | `CONFIRMED`, `CHECKED_IN`, `AWAITING`, `CANCELLED`, `CHECKED_OUT`. Le check-out vise la facture et devient `CHECKED_OUT_PAID` ou `CHECKED_OUT_UNPAID` |
| PATCH | `/:id/close` | `bookings.close` | Clôture définitive, uniquement depuis `CHECKED_OUT_PAID` |
| PATCH | `/:id/reassign` | `bookings.reassign` | Change de chambre ou de dates, recalcule le montant |
| POST | `/:id/rooms` | `bookings.manage_rooms` | Ajoute une chambre |
| DELETE | `/:id/rooms/:roomId` | `bookings.manage_rooms` | Retire une chambre |
| POST | `/:id/rooms/:roomId/extras` | `bookings.manage_rooms` | Ajoute un supplément à une chambre |
| PATCH | `/:id/rooms/:roomId/extras/:extraId` | `bookings.manage_rooms` | Modifie la quantité d'un supplément |
| DELETE | `/:id/rooms/:roomId/extras/:extraId` | `bookings.manage_rooms` | Retire un supplément |
| DELETE | `/:id` | `bookings.delete` | Supprime une réservation |
| POST | `/:id/notes` | `bookings.add_note` | Ajoute une note |
| DELETE | `/:id/notes/:noteId` | `bookings.delete_note` | Supprime une note |

Permissions vérifiées dans le service, sans route propre : `bookings.checkout_unpaid` (check-out avec un solde dû) et `bookings.modify_after_checkout` (modifier un séjour check-outé non clôturé).

## Chambres — `/api/rooms` et `/api/room-types` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/rooms/features` | `rooms.view` | Catalogue des équipements |
| POST | `/rooms/features` | `rooms.manage_features` | Ajoute un équipement |
| DELETE | `/rooms/features/:id` | `rooms.manage_features` | Supprime un équipement |
| GET | `/rooms/available` | `rooms.view` | Chambres libres sur une période |
| GET | `/rooms/cleaning` | `rooms.view` | Chambres et leur ménage : tâche ouverte, arrivée et départ du jour |
| PUT | `/rooms/:id/cleaning` | `rooms.update_cleaning` | `status` = `DIRTY` (demande le ménage) ou `CLEAN` (termine la tâche ouverte). Sans effet si c'est déjà le cas |
| GET | `/rooms` | `rooms.view` | Liste |
| GET | `/rooms/:id` | `rooms.view` | Détail |
| POST | `/rooms` | `rooms.create` | Création |
| PATCH | `/rooms/:id` | `rooms.update` | Modification, dont le statut (`AVAILABLE`, `OCCUPIED`, `MAINTENANCE`…) |
| DELETE | `/rooms/:id` | `rooms.delete` | Suppression |
| GET | `/room-types`, `/room-types/:id` | `roomTypes.view` | Types de chambre et tarifs |
| POST, PATCH, DELETE | `/room-types[/:id]` | `roomTypes.manage` | Gestion des types |

## Suppléments — `/api/extras` (JWT)

| Méthode | Chemin | Permission |
| --- | --- | --- |
| GET | `/`, `/:id` | `extras.view` |
| POST, PATCH, DELETE | `/[:id]` | `extras.manage` |

## Clients — `/api/guests` (JWT)

| Méthode | Chemin | Permission |
| --- | --- | --- |
| GET | `/`, `/:id` | `guests.view` |
| POST | `/` | `guests.create` |
| PATCH | `/:id` | `guests.update` |
| DELETE | `/:id` | `guests.delete` |
| POST | `/:id/notes` | `guests.add_note` |
| DELETE | `/:id/notes/:noteId` | `guests.delete_note` |

## Factures — `/api/invoices` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/` | `invoices.view` | Liste filtrable |
| GET | `/booking/:bookingId` | `invoices.view` | Factures, acomptes et avoirs d'une réservation |
| GET | `/deposits/outstanding` | `ledger.view_reports` | Avances en cours (compte 419100) |
| GET | `/deposits/status/:bookingId` | `invoices.view` | Acompte attendu et reçu pour une réservation |
| POST | `/:id/deposits/transfer` | `invoices.record_payment` | Change les anciens acomptes de la réservation en paiements du brouillon de séjour `:id` |
| GET | `/:id` | `invoices.view` | Détail d'un document |
| POST | `/generate` | `invoices.generate` | Facture d'une réservation antérieure à la création automatique. Renvoie le brouillon s'il existe |
| POST | `/:id/validate` | `invoices.validate` | Visa manuel. Refusé (409) pour une facture de séjour tant que la réservation n'est pas check-outée |
| PATCH | `/:id` | `invoices.update` | Notes, échéance, montant de TVA |
| POST | `/:id/cancel` | `invoices.cancel` | Annulation (avoir si la facture est visée) |
| DELETE | `/:id` | `invoices.delete_draft` | Supprime un brouillon jamais visé et sans paiement |
| POST | `/:id/items` | `invoices.update` | Ajoute une ligne manuelle |
| POST | `/:id/discounts` | `invoices.update` | Ajoute une remise |
| PATCH | `/:id/items/:itemId` | `invoices.update` | Modifie une ligne manuelle |
| DELETE | `/:id/items/:itemId` | `invoices.update` | Supprime une ligne manuelle |
| POST | `/:id/payments` | `invoices.record_payment` | Encaissement. Au-delà du reste dû : `invoices.overpay` |
| POST | `/:id/refunds` | `invoices.record_payment` | Remboursement d'un trop-perçu (paiement négatif) |
| DELETE | `/:id/payments/:paymentId` | `invoices.void_payment` | Annulation d'un paiement |

## Paiements, comptabilité, dépenses

### `/api/payments` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/` | `payments.view` | Historique des paiements |

### `/api/ledger` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/cash-accounts` | `ledger.view_cash_accounts` | Comptes de trésorerie visibles et soldes. Tous les comptes avec `ledger.access_all_accounts` |
| GET | `/usable-accounts` | aucune (chaque usage vérifie la sienne) | Comptes utilisables par usage (`PAYMENT`, `REFUND`, `EXPENSE`, `TRANSFER_FROM`, `TRANSFER_TO`), y compris masqués, sans solde |
| GET | `/cash-account-groups` | `ledger.view_cash_accounts` | Comptes de trésorerie groupés par classe |
| GET | `/entries` | `ledger.view_cash_accounts` | Écritures (relevé d'un compte) |
| GET | `/accounts` | `ledger.manage_accounts` | Plan comptable |
| POST | `/accounts` | `ledger.manage_accounts` | Crée un compte |
| PATCH | `/accounts/:id` | `ledger.manage_accounts` | Modifie un compte |
| GET | `/access` | `ledger.manage_accounts` | Matrice rôles × comptes de trésorerie |
| PUT | `/access/:roleId` | `ledger.manage_accounts` | Accès d'un rôle aux trésoreries (voir, encaisser, rembourser, payer des dépenses, virements) |
| GET | `/summary` | `ledger.view_reports` | Résumé par compte |
| POST | `/transfer` | `ledger.transfer` | Virement entre trésoreries |
| POST | `/contributions` | `ledger.contribute` | Apport externe (101000) |
| GET | `/balance-sheet` | `ledger.view_reports` | Bilan |
| GET | `/income-statement` | `ledger.view_reports` | Compte de résultat |
| GET | `/export` | `ledger.view_reports` | Export CSV du grand livre |

### `/api/expenses` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/categories` | `expenses.view` | Catégories |
| POST, PATCH | `/categories[/:id]` | `expenses.manage_categories` | Gestion des catégories |
| GET | `/` | `expenses.view` | Dépenses des trésoreries visibles. Toutes avec `expenses.view_all_accounts` |
| POST | `/` | `expenses.create` | Enregistre une dépense et son écriture |
| POST | `/:id/void` | `expenses.void` | Annule une dépense (`reason` obligatoire) par une écriture inverse. 409 si elle est déjà annulée |

### `/api/kpi` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/` | `ledger.view_reports` | Indicateurs d'occupation, de facturation et de rentabilité sur une période |
| PUT | `/occupancy-target` | `kpi.manage_target` | Objectif d'occupation mensuel |

## État du jour — `/api/daily-overview` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/?date=AAAA-MM-JJ` | par partie | Réservations (`bookings.view`), trésorerie (`ledger.view_cash_accounts`) et dépenses (`expenses.view`) de la journée ; une partie non autorisée vaut `null` |

## Clôtures de caisse — `/api/cash-closings` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/daily` | `cash.count` | Rapport journalier des caisses |
| POST | `/` | `cash.count` | Ouvre une clôture pour une caisse visible |
| GET | `/:id` | `cash.count` | Détail. Le théorique n'est renvoyé qu'après le comptage, sauf `cash.view_expected_before_count` |
| PUT | `/:id/count` | `cash.count` | Saisit le comptage (billetage) |
| POST | `/:id/submit` | `cash.count` | Soumet. Commentaire obligatoire si l'écart n'est pas nul |
| POST | `/:id/recount` | `cash.validate` | Demande un recomptage |
| POST | `/:id/validate` | `cash.validate` | Valide et passe l'écart en écriture `CASH_ADJUSTMENT` |

## Inventaire — `/api/inventory` (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/categories` | `inventory.view` | Catégories |
| POST, PATCH | `/categories[/:id]` | `inventory.manage_catalog` | Gestion des catégories |
| GET | `/items`, `/items/:id` | `inventory.view` | Articles et variantes. Coûts masqués sans `inventory.view_value` |
| POST, PATCH | `/items[/:id]` | `inventory.manage_catalog` | Gestion des articles |
| POST | `/items/:id/variants` | `inventory.manage_catalog` | Crée des variantes et répartit la quantité existante |
| GET | `/movements` | `inventory.view` | Journal des mouvements |
| POST | `/movements` | `inventory.view` + permission du type | Mouvement. Consommation et casse : `inventory.record_usage` ; achat : `inventory.receive` ; perte et rebut : `inventory.dispose` |
| GET | `/counts`, `/counts/:id` | `inventory.count` | Inventaires (comptages) |
| POST | `/counts` | `inventory.validate_count` | Ouvre un inventaire (un seul en cours) |
| PATCH | `/counts/:id/lines` | `inventory.count` | Saisit des quantités comptées |
| POST | `/counts/:id/validate` | `inventory.validate_count` | Valide : écarts passés en `ADJUSTMENT` |
| POST | `/counts/:id/cancel` | `inventory.validate_count` | Annule un inventaire en cours |

## Tâches — `/api/tasks` (JWT)

Une tâche hors de portée renvoie 404. Chaque tâche est renvoyée avec `actions`, les actions permises à l'appelant.

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/mine` | `tasks.view` | Mes tâches ouvertes (moi et mon rôle) et celles terminées aujourd'hui |
| GET | `/` | `tasks.view_all` | Liste paginée. Filtres `status`, `due` (`overdue`, `today`), `assigneeId`, `roleId`, `unassigned`, `priority`, `roomId`, `search` |
| GET | `/assignees` | `tasks.manage` | Personnes et rôles à qui attribuer |
| POST | `/` | `tasks.manage` | Crée une tâche |
| POST | `/batch` | `tasks.manage` | Crée 1 à 50 tâches (`titles`) avec les mêmes réglages, tout ou rien |
| POST | `/assign` | `tasks.manage` | Attribue 1 à 50 tâches (`ids`) à une personne, un rôle ou personne (`null`) ; celles déjà fermées sont ignorées |
| POST | `/complete` | `tasks.manage` | Termine plusieurs tâches ; celles déjà fermées sont ignorées |
| GET | `/:id` | `tasks.view` | Détail et historique |
| PATCH | `/:id` | `tasks.manage` | Modifie ou réattribue |
| POST | `/:id/start`, `/:id/claim`, `/:id/release` | `tasks.view` | Commence, prend, rend à l'équipe |
| POST | `/:id/complete`, `/:id/reopen` | `tasks.view` | Termine, rouvre |
| POST | `/:id/cancel` | `tasks.manage` | Annule, motif obligatoire |
| PUT | `/:id/checklist/:itemId` | `tasks.view` | Coche ou décoche un point (`done`), pour qui peut terminer la tâche |
| POST | `/:id/comments` | `tasks.view` | Commente |

### Tâches récurrentes — `/api/task-templates` (JWT, `tasks.manage_templates`)

| Méthode | Chemin | Rôle |
| --- | --- | --- |
| GET | `/`, `/:id` | Modèles |
| GET | `/assignees` | Personnes et rôles à qui attribuer |
| POST, PATCH | `/`, `/:id` | Crée ou remplace un modèle (`frequency` = `DAILY`, `WEEKLY` avec `weekdays`, `MONTHLY` avec `monthDay`) |
| POST | `/:id/pause`, `/:id/resume` | Suspend, reprend |
| DELETE | `/:id` | Supprime le modèle, pas ses tâches |

## Personnel et administration (JWT)

| Méthode | Chemin | Permission | Rôle |
| --- | --- | --- | --- |
| GET | `/staff`, `/staff/:id` | `staff.view` | Annuaire. Chaque membre porte `actions`, les actions permises au demandeur |
| GET | `/staff/roles` | `staff.view` | Rôles, avec `assignable` |
| POST | `/staff` | `staff.create` | Crée un compte (première connexion avec changement de mot de passe) |
| PATCH | `/staff/:id` | `staff.update` | Modifie. Rôle et statut : `staff.assign_role`, jamais les siens |
| PATCH | `/staff/:id/password` | `staff.manage_password` | Mot de passe provisoire, à changer à la connexion suivante. Ferme les sessions |
| POST | `/staff/:id/revoke-sessions` | `staff.manage_password` | Déconnecte le compte de tous ses appareils |
| DELETE | `/staff/:id` | `staff.delete` | Supprime un compte jamais utilisé (409 sinon : le désactiver) |
| GET, POST, PATCH | `/roles[/:id]` | `permissions.manage` | Rôles configurables |
| GET, PATCH | `/permissions` | `permissions.manage` | Matrice des permissions. Le PATCH vide le cache |
| GET | `/audit-logs`, `/audit-logs/resource-types`, `/audit-logs/users` | `auditLogs.view` | Journal d'audit (filtres `userId`, `resourceType`, `failed`, `dateFrom`, `dateTo`), domaines et auteurs présents |
| GET | `/settings` | JWT seul | Réglages de l'hôtel (taux de TVA par défaut) |
| PATCH | `/settings` | `settings.manage` | Modifie les réglages |

## Demandes du site, côté personnel — `/api/website-requests`

JWT. Toutes les routes, sauf `/push/unsubscribe`, exigent `websiteRequests.view`.

| Méthode | Chemin | Permission en plus | Rôle |
| --- | --- | --- | --- |
| POST | `/push/unsubscribe` | aucune (pas même `websiteRequests.view`) | Désabonne un appareil des notifications |
| GET | `/pending-count` | — | Nombre de demandes à traiter |
| GET | `/` | — | Liste paginée, filtre par statut et recherche |
| GET | `/push/public-key` | — | Clé VAPID publique |
| POST | `/push/subscribe` | — | Abonne l'appareil |
| GET | `/events` | — | Événements depuis `after` (fenêtre maximale de 7 jours) |
| GET | `/payment-sheet` | — | Instructions de paiement par défaut |
| PUT | `/payment-sheet` | `bookings.create` + `bookings.update_status` | Modifie les instructions de paiement |
| GET | `/:id/proofs/:proofId` | — | Télécharge une preuve de paiement |
| GET | `/:id/rooms` | — | Chambres physiques proposables pour la demande |
| POST | `/:id/approve` | `bookings.create` + `bookings.update_status` | Accepte : crée le séjour `AWAITING`, affecte les chambres, fixe l'échéance de l'acompte |
| POST | `/:id/reject` | `bookings.update_status` | Refuse avec un motif |
| POST | `/:id/confirm` | `bookings.update_status` + `invoices.record_payment` | Confirme. Exige l'acompte complet encaissé sur la facture du séjour |

## API publique du site — `/api/public`

Limite de 60 requêtes par minute et par IP, `Cache-Control: no-store`. Les écritures vérifient que l'en-tête `Origin` est `WEBSITE_URL`.

| Méthode | Chemin | Auth | Rôle |
| --- | --- | --- | --- |
| GET | `/room-types` | — | Catégories publiées, capacités et tarifs |
| GET | `/availability` | — | Disponibilité par catégorie pour `arrival` et `departure` |
| GET | `/auth/providers` | — | Fournisseurs de connexion actifs (Google si configuré) |
| POST | `/auth/register` | — | Inscription. Envoie un lien de confirmation valable 1 h |
| POST | `/auth/verify` | — | Confirme l'email et ouvre la session |
| POST | `/auth/login` | — | Connexion email et mot de passe |
| POST | `/auth/password/forgot` | — | Lien de réinitialisation (réponse identique que le compte existe ou non) |
| POST | `/auth/password/reset` | — | Nouveau mot de passe |
| GET | `/auth/google` | — | Redirection vers Google (PKCE) |
| GET | `/auth/google/callback` | — | Retour de Google, ouvre la session |
| GET | `/auth/me` | Cookie | Client connecté |
| POST | `/auth/logout` | Cookie | Déconnexion |
| POST | `/reservation-requests` | Cookie | Nouvelle demande multichambre. En-tête `Idempotency-Key` recommandé. Montants recalculés côté serveur |
| GET | `/reservation-requests` | Cookie | Demandes du client |
| POST | `/reservation-requests/:id/cancel` | Cookie | Annulation par le client, tant qu'aucun paiement n'est enregistré |
| POST | `/reservation-requests/:id/proofs` | Cookie | Dépôt d'une preuve. Corps binaire (`Content-Type` = type du fichier), paramètres `name` et `note` en query, 5 Mo maximum |
| DELETE | `/reservation-requests/:id/proofs/:proofId` | Cookie | Retire une preuve |
