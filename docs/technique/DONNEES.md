# Modèle de données

Source de vérité : `server/prisma/schema.prisma`. PostgreSQL 16, accès via Prisma 7. Identifiants `cuid()`. Montants en entiers (ariary). Dates en `timestamp` UTC, sauf mention contraire.

## Vue d'ensemble

```
Role ─< User ─< (créateur, encaisseur, auteur…)
  │
  ├─< RolePermission >─ Permission
  └─< RoleLedgerAccount >─ LedgerAccount (trésoreries)

Guest ─< Booking ─< BookingRoom >─ Room >─ RoomType
  │        │            └─< BookingRoomExtra >─ Extra
  │        ├─< BookingNote
  │        ├─< Invoice ─< InvoiceItem
  │        │      └─< Payment >─ LedgerAccount
  │        └── WebsiteRequest (0..1)
  └─< GuestNote

JournalEntry ─< JournalLine >─ LedgerAccount ─< (parent / enfants)
Expense >─ ExpenseCategory, Expense >─ LedgerAccount (payé depuis)

WebsiteCustomer ─< WebsiteSession, WebsiteRequest ─< WebsitePaymentProof, WebsiteEmail, WebsiteEvent

InventoryCategory ─< InventoryItem ─< InventoryItem (variantes) ─< InventoryMovement
InventoryCount ─< InventoryCountLine
CashClosing ─< CashClosingDeclaredLine, CashClosing >─ LedgerAccount (caisse)
```

## Modèles par domaine

### Personnel et droits

| Modèle | Rôle |
| --- | --- |
| `User` | Membre du personnel : identifiant, email facultatif, mot de passe bcrypt, statut `ACTIVE`/`INACTIVE`, `isFirstLogin` (vrai à la création), jeton de réinitialisation, `tokenVersion` (version des sessions), `lastLogin` (dernière connexion par mot de passe), `lastActiveAt` (dernière utilisation) |
| `Role` | Rôle configurable. Seed : ADMIN, MANAGER, GERANT, HOUSEKEEPING |
| `Permission` | Catalogue des actions protégées (`key`, `domain`, `description`) |
| `RolePermission` | Matrice rôle × permission |
| `RoleLedgerAccount` | Accès d'un rôle à une trésorerie : voir, encaisser, rembourser, payer des dépenses, source ou arrivée d'un virement. Un rôle sans aucune ligne voit tout ; `ledger.access_all_accounts` court-circuite tout (`lib/treasuryAccess.ts`) |
| `StaffPushSubscription` | Abonnement push Web d'un appareil |
| `AuditLog` | Journal des requêtes mutantes |

### Hébergement et séjours

| Modèle | Rôle |
| --- | --- |
| `RoomType` | Type de chambre : nom, tarif catalogue, capacité. **Seul critère de catégorisation** : l'ancien champ `category` a été supprimé, ne pas le réintroduire |
| `Room` | Chambre physique. Statut `AVAILABLE`, `OCCUPIED`, `MAINTENANCE`, `RESERVED` |
| `RoomFeature` | Équipement de chambre |
| `Guest`, `GuestNote` | Client de l'hôtel et notes |
| `Booking` | Réservation : client, `arrival`/`departure`, `status`, `totalAmount`, `checkedInAt`/`checkedOutAt` (horodatage réel du geste) |
| `BookingRoom` | Chambre d'une réservation, avec ses propres dates et le tarif figé (`roomRate`). Unique par (`bookingId`, `roomId`). Index (`roomId`, `arrival`, `departure`) pour la détection de conflits |
| `Extra`, `BookingRoomExtra` | Suppléments (lit d'appoint…) et leur affectation à une chambre réservée. Tarification `ExtraPricing` |
| `BookingNote` | Notes de réservation |
| `HotelSettings` | Ligne unique `id = "default"` : `defaultTaxRate`, `cleaningRoleId` (équipe de ménage). Ligne absente = valeurs par défaut |
| `KpiOccupancyTarget` | Objectif d'occupation mensuel |

### Facturation et comptabilité

| Modèle | Rôle |
| --- | --- |
| `Invoice` | Document : `kind` = `STANDARD` (séjour), `DEPOSIT` (acompte, historique) ou `CREDIT_NOTE` (avoir). `validatedAt` null = brouillon sans numéro, absent du grand livre. `relatesToInvoiceId` : facture créditée par un avoir. `appliedToInvoiceId` : facture sur laquelle un acompte est imputé. `retainedAmount` : frais d'annulation HT retenus |
| `InvoiceItem` | Ligne. `source` = `BOOKING` (dérivée du séjour, réécrite à chaque resynchronisation) ou `MANUAL` (saisie à la main). `discountRate` : remise en pourcentage, recalculée |
| `Payment` | Encaissement ou remboursement (montant **négatif**). `method` = canal affiché, `accountId` = trésorerie réelle qui a reçu l'argent |
| `LedgerAccount` | Compte du plan comptable, hiérarchique (`parentId`). `isCashAccount` = lieu physique d'argent. `allowedMethods` = méthodes de paiement acceptées |
| `JournalEntry`, `JournalLine` | Écriture en partie double (`debit`/`credit`), avec sa `source` et ses liens vers le paiement, la facture ou la dépense d'origine |
| `Expense`, `ExpenseCategory` | Dépense, payée depuis une trésorerie. Chaque catégorie débite un compte de charge de classe 6. `voidedAt` renseigné = dépense annulée, exclue des totaux |
| `CashClosing`, `CashClosingDeclaredLine` | Clôture de caisse : arrêt `cutoffAt`, montant compté, théorique, écart, statut, source `APP` ou `IMPORT`. Unique par (`accountId`, `businessDate`) |

### Site public

| Modèle | Rôle |
| --- | --- |
| `WebsiteCustomer` | Compte client du site. Email **toujours vérifié** (lien ou Google) |
| `WebsiteSession` | Session (hash du jeton, expiration à 7 jours) |
| `WebsiteEmailToken` | Jeton de confirmation ou de réinitialisation (hash, `purpose`, 1 h) |
| `WebsiteRequest` | Demande de réservation : coordonnées, dates, lignes (`Json`), montants recalculés, `status`, instructions de paiement, échéance `expiresAt`, séjour lié `bookingId` (unique), langue, `idempotencyKeyHash` |
| `WebsitePaymentProof` | Preuve de paiement stockée en base (binaire), supprimée 1 an après le départ prévu |
| `WebsiteEmail` | Outbox des emails de suivi : tentatives, prochaine tentative, date d'envoi |
| `WebsiteEvent` | Événement à signaler au personnel, purgé après 30 jours |
| `WebsiteSetting` | Réglages clé / valeur du site (instructions de paiement par défaut), avec l'auteur de la dernière modification |

### Inventaire

| Modèle | Rôle |
| --- | --- |
| `InventoryCategory` | Catégorie d'articles |
| `InventoryItem` | Article. `parentId` : variante (un seul niveau). Seuls les articles sans variante active et les variantes portent une `quantity`. Un `CHECK` en base interdit une quantité négative |
| `InventoryMovement` | Journal immuable. Type `INITIAL`, `PURCHASE`, `CONSUMPTION`, `BREAKAGE`, `LOSS`, `DISPOSAL`, `ADJUSTMENT`, `RECLASSIFICATION`. Liens facultatifs vers une réservation, une dépense, un inventaire (`countId`) |
| `InventoryCount`, `InventoryCountLine` | Inventaire (comptage) et lignes figées à l'ouverture |

### Tâches

| Modèle | Rôle |
| --- | --- |
| `Task` | Tâche. Attribuée à une personne (`assigneeId`), à un rôle (`assignedRoleId`) ou à personne ; les deux ensemble quand un membre du rôle l'a prise. `completedById` : auteur de la saisie |
| `TaskEvent` | Historique immuable, commentaires compris |
| `TaskTemplate` | Tâche récurrente. `Task` porte `templateId` et `occurrenceDate`, uniques ensemble |
| `TaskChecklistItem` | Point à cocher d'une tâche, copié du modèle à la création |

## Énumérations clés

| Énumération | Valeurs |
| --- | --- |
| `BookingStatus` | `AWAITING`, `CONFIRMED`, `CHECKED_IN`, `CHECKED_OUT_UNPAID`, `CHECKED_OUT_PAID`, `CLOSED`, `CANCELLED`, `CHECKED_OUT` (historique, plus jamais écrit) |
| `InvoiceKind` | `STANDARD`, `DEPOSIT`, `CREDIT_NOTE` |
| `InvoiceStatus` | `PENDING`, `PARTIALLY_PAID`, `PAID`, `REFUNDED`, `CANCELLED` |
| `PaymentMethod` | `CASH`, `CARD`, `BANK_TRANSFER`, `ONLINE`, `MVOLA`, `ORANGE_MONEY` |
| `PaymentStatus` | `COMPLETED`, `PENDING`, `FAILED`, `REFUNDED` |
| `LedgerAccountType` | `ASSET`, `LIABILITY`, `EQUITY`, `REVENUE`, `EXPENSE` |
| `JournalSource` | `INVOICE`, `CREDIT_NOTE`, `PAYMENT`, `PAYMENT_VOID`, `EXPENSE`, `EXPENSE_VOID`, `TRANSFER`, `CONTRIBUTION`, `MANUAL`, `CASH_ADJUSTMENT`, `INVOICE_CANCEL` (historique) |
| `WebsiteRequestStatus` | `PENDING`, `AWAITING_PAYMENT`, `CONFIRMED`, `REJECTED`, `EXPIRED`, `CANCELLED` |
| `RoomStatus` | `AVAILABLE`, `OCCUPIED`, `MAINTENANCE`, `RESERVED` |

Les valeurs historiques restent dans l'énumération pour lire les anciennes lignes. Ne pas les supprimer sans migrer ces lignes.

## Vues SQL (KPI)

Le tableau de bord KPI lit cinq vues en lecture seule, déclarées comme `view` dans le schéma (fonctionnalité Prisma `views`). Toute l'agrégation SQL vit dans ces vues. `kpi.service.ts` ne fait que filtrer une période et calculer des ratios.

| Vue | Grain |
| --- | --- |
| `kpi_room_night` | Une ligne par nuitée-chambre (`generate_series` sur chaque `BookingRoom`), avec le tarif figé et le tarif catalogue |
| `kpi_room` | Une ligne par chambre, y compris sans vente |
| `kpi_ledger_daily` | Grand livre agrégé par jour, compte et source |
| `kpi_invoice` | Une ligne par facture `STANDARD` visée |
| `kpi_room_inventory` | Chambres par type. `roomsAvailable` exclut le statut `MAINTENANCE` **courant** (pas d'historique de statut) |

Leur DDL est écrit à la main dans les migrations `*_kpi_hotelier_views`, `*_kpi_room_detail` et `*_kpi_occupancy_target`, car Prisma ne gère pas le DDL des vues. **Une migration qui modifie une colonne utilisée par une vue doit d'abord supprimer la vue (`DROP VIEW`), puis la recréer.**

## Plan comptable

Seed : `prisma/seedChartOfAccounts.ts`. Comptes structurants :

| Code | Compte | Usage |
| --- | --- | --- |
| 101000 | Capital / apports | Apports externes |
| 411000 | Clients | Créance née au visa de la facture |
| 419100 | Clients — avances et acomptes reçus | Argent reçu avant le visa (brouillon, anciens acomptes) |
| 4457000 | TVA collectée | TVA des factures visées |
| 4456000 | TVA déductible | — |
| 401000 | Fournisseurs | — |
| 5xx | Trésorerie | Comptes `isCashAccount` : 512100 BMOI, 512200 BNI, 517100 Mvola, 517200 et 517300 Orange Money, 530000 caisse principale, 531100 petite caisse |
| 6xx | Charges | Achats, énergie, entretien, publicité, personnel, frais bancaires, autres |
| 658000 / 758000 | Écarts de caisse | Manquant / excédent constaté à la validation d'une clôture |
| 706000 | Prestations d'hébergement | Chiffre d'affaires du séjour |
| 708500 | Frais d'annulation retenus | Part retenue d'une facture annulée |
| 709000 | Rabais, remises et ristournes | Remises |

Les écritures produites par chaque opération sont décrites dans [ECRITURES_COMPTABLES.md](ECRITURES_COMPTABLES.md).

## Migrations

- Dossier `server/prisma/migrations/`, une migration par changement. Création en développement : `npm run db:migrate`.
- Application en préprod et en production : `prisma migrate deploy`, lancé automatiquement au démarrage du conteneur `server`.
- **Données de référence.** Le seed n'est jamais rejoué en production. Une permission, un compte comptable ou un réglage nouveau doit donc aussi être inséré par une migration SQL idempotente (`INSERT … ON CONFLICT DO NOTHING`).
- **Ce que Prisma ne sait pas faire**, écrit à la main dans le SQL de la migration : DDL des vues, contraintes `CHECK` (quantité d'inventaire positive). Prisma supprimerait aussi un index partiel qu'il ne connaît pas. C'est pourquoi l'unicité des noms d'articles d'inventaire est vérifiée par le service, sous verrou, plutôt que par un index partiel.
- Après une modification du schéma : `npm run db:generate` pour régénérer le client.

## Scripts de rattrapage et d'audit

| Fichier | Usage |
| --- | --- |
| `prisma/backfillStayInvoices.ts` | Crée la facture de séjour des réservations qui n'en ont pas |
| `prisma/backfillCheckoutStatus.ts` | Une fois, après `split_checked_out_statuses` : convertit l'ancien statut `CHECKED_OUT` en `CHECKED_OUT_PAID`/`UNPAID`. Idempotent |
| `prisma/backfillLedgerHistory.ts` | Une fois, à la mise en service de la comptabilité : poste les écritures des factures et paiements antérieurs. Idempotent |
| `scripts/audit-facturation.sql` | Requêtes de contrôle de cohérence de la facturation |
| `scripts/move-mvola-payments*.sql` | Reclassement ponctuel de paiements Mvola |
| `scripts/gerance/` | Import des rapports de gérance (Messenger) en clôtures `IMPORT` indicatives. Les données réelles ne sont jamais versionnées |

Lancer un script en conteneur : `npx tsx prisma/<script>.ts`. Faire une sauvegarde de la base avant tout script qui écrit.
