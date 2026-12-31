# Règles métier implémentées

Ce document décrit le comportement du code, et où il se trouve. Les besoins et les décisions encore ouvertes sont dans [CAHIER_DE_CONCEPTION.md](../../CAHIER_DE_CONCEPTION.md). Le parcours utilisateur est dans [MANUEL_UTILISATION.md](../../MANUEL_UTILISATION.md).

## Réservations

Code : `server/src/services/booking.service.ts`, `server/src/lib/bookingStatus.ts`, `client/src/lib/bookingStatus.ts`.

### Statut en base et statut effectif

Une réservation a un `status` en base et un `effectiveStatus` calculé à chaque lecture par `computeEffectiveStatus`, selon la date du jour.

| `status` en base | `effectiveStatus` |
| --- | --- |
| `AWAITING` | `awaiting` : en attente (par exemple une demande du site acceptée, acompte pas encore confirmé) |
| `CONFIRMED` | `upcoming` (arrivée future), `due_checkin` (arrivée aujourd'hui ou passée, en cours de séjour), `overdue` (départ passé sans check-in) |
| `CHECKED_IN` | `in_progress`, `due_checkout` (départ aujourd'hui), `overdue` (départ dépassé sans check-out) |
| `CHECKED_OUT_UNPAID` | `checked_out_unpaid` |
| `CHECKED_OUT_PAID` | `checked_out_paid` |
| `CLOSED` | `closed` : final |
| `CANCELLED` | `cancelled` |
| `CHECKED_OUT` (historique) | `checked_out_unpaid`. Plus jamais écrit |

`TERMINAL_STATUSES` (annulée, check-outée, clôturée) liste les statuts où la chambre n'est plus occupée. Réutilisez cette constante dans toute vérification de conflit, plutôt que de recopier la liste.

### Transitions

- **Check-out** (`PATCH /:id/status` avec `CHECKED_OUT`) : le service ne persiste jamais `CHECKED_OUT`. Il vise la facture du séjour (voir plus bas), puis écrit `CHECKED_OUT_PAID` ou `CHECKED_OUT_UNPAID` selon le solde. Un check-out avec un solde dû exige `bookings.checkout_unpaid`.
- **Resynchronisation** : un paiement enregistré ou annulé après le départ fait passer automatiquement le statut entre `CHECKED_OUT_UNPAID` et `CHECKED_OUT_PAID` (`resyncCheckoutPaymentStatus`). Jamais vers `CLOSED`.
- **Clôture** (`PATCH /:id/close`, `bookings.close`) : uniquement depuis `CHECKED_OUT_PAID`, sinon 409. Une réservation clôturée n'évolue plus.
- **Modification après départ** (réassigner, chambres, suppléments) sur un séjour check-outé non clôturé : exige `bookings.modify_after_checkout`.
- **Réactivation** d'une réservation annulée (« Annuler l'annulation ») : traitée comme une nouvelle occupation des chambres, avec verrou et vérification de conflit.

### Double réservation

Toute écriture qui occupe une chambre verrouille d'abord les lignes `Room` concernées (`SELECT … FOR UPDATE`, triées par `id`), puis vérifie les chevauchements avec les `BookingRoom` non terminales. Les chemins concernés sont la création, l'acceptation d'une demande du site, la réassignation, l'ajout de chambre et la réactivation. Test : `server/tests/bookings/doubleBooking.test.ts`.

### Liste par défaut

`GET /api/bookings` exclut `CANCELLED`, `CHECKED_OUT_PAID` et `CLOSED`, sauf si un `status` ou une `search` est fourni. Avec le tri par défaut (`arrival asc`), cela fait remonter les séjours en cours ou en retard, puis à venir. Ne retirez pas cette exclusion sans prévoir un autre tri : les plus anciennes réservations domineraient la première page.

### Statut des chambres

- Le planificateur passe en `OCCUPIED` les chambres des arrivées du jour, au démarrage puis chaque nuit à 00:01.
- `lib/roomStatus.ts` met le statut à jour lors des gestes (check-in, check-out…), dans la transaction appelante.
- Une chambre en `MAINTENANCE` n'est pas modifiée par le planificateur.

## Facturation et comptabilité

Code : `server/src/services/invoice.service.ts`, `ledger.service.ts`. Miroir client du calcul de solde : `invoiceBalance` dans `client/src/`.

### Le brouillon est le folio du séjour

- **Créé avec la réservation**, dans la même transaction (`ensureStayInvoice`). Cela vaut pour la création, l'acceptation d'une demande du site, la réactivation d'une réservation annulée et le check-out d'une réservation qui n'en avait pas. Une réservation non annulée a toujours une facture de séjour.
- **Taux de TVA** : `HotelSettings.defaultTaxRate`, réglé par un ADMIN dans `Settings.tsx`. Il reste ajustable facture par facture (`PATCH /invoices/:id`, `taxAmount`).
- **Échéance** (`dueAt`) : fixée au jour de génération, non affichée.
- **La facture suit le séjour** (`syncInvoiceWithBooking`, appelée après toute mutation de chambres, de dates ou de suppléments). Les lignes `BOOKING` à total positif sont réécrites, les remises en pourcentage et la TVA recalculées. Les lignes `MANUAL` et les anciennes déductions d'acompte (`BOOKING` négatif) ne sont jamais touchées.

### Encaissement avant et après le visa

| Moment | Écriture du paiement |
| --- | --- |
| Sur le brouillon (avant le départ) | Trésorerie D / **419100** C (avance reçue, pas encore de créance) |
| Après le visa | Trésorerie D / 411000 C |
| Annulation d'un paiement du brouillon | Contre-passation sur 419100 avant le visa, sur 411000 après |
| Remboursement d'un trop-perçu (`/refunds`) | Paiement négatif : 411000 D / trésorerie C |

Paiement, annulation de paiement et visa verrouillent la ligne `Booking` : jamais d'avance reçue pendant un visa sans être rapprochée.

### Visa

- **Automatique au check-out** (`updateStatus` → `validateInTx`). La créance, le chiffre d'affaires et la TVA sont constatés à la fin de la prestation : 411000 D (TTC) / 706000 C (HT, net des remises présentes au visa) / 4457000 C (TVA). Le détail de toutes les écritures est dans [ECRITURES_COMPTABLES.md](ECRITURES_COMPTABLES.md).
- Au visa, les avances du brouillon sont rapprochées (419100 D / 411000 C), et les anciens acomptes non annulés sont déduits (ligne négative, rattachement par `appliedToInvoiceId`).
- **Jamais avant le départ** : le visa manuel (`invoices.validate`) d'une facture de séjour est refusé (409) tant que la réservation n'est pas dans `CHECKED_OUT_STATUSES`. Il ne sert qu'à une facture générée après le départ.
- Le visa attribue le numéro (`INV-AAAA-NNNN`) et fixe `issuedAt`, date d'émission légale.

### Après le visa

- La facture reste modifiable (lignes, remises, TVA) et suit encore le séjour. Chaque variation passe une **écriture correctrice** (706000 / 709000 / 4457000 contre 411000) : `applyInvoiceItemDelta`, `update`.
- **Statut de paiement** : `syncInvoiceStatus`. Pour un brouillon : paiements du brouillon + acomptes non imputés, contre le total. C'est ce statut que lit `computePaymentStatus`, et donc le bouton Check-out d'un GERANT.

### Soldes, avoirs et trop-perçu

`balanceOf` (miroir client `invoiceBalance`) :

- dû = montant − avoirs visés ;
- encaissé = paiements nets + acomptes imputés ;
- trop-perçu = encaissé − dû − déjà rendu par les avoirs.

Un avoir rend au plus le trop-perçu du document crédité (`refundableOn`). Il passe `PAID` (« Soldé ») quand plus rien n'est à rendre. Tout mouvement resynchronise le document et ses avoirs (`syncDocumentAndRelated`).

### Annulation

- **Facture visée** : avoir d'annulation (`AVO-…`). La part retenue HT (`retainedAmount`) est reclassée de 706000 vers 708500 au visa de l'avoir ; sa TVA reste collectée.
- **Réservation annulée** (`cancelInvoiceForBooking`) :
  - brouillon ayant reçu de l'argent → visé puis annulé par un avoir (part retenue en 708500, reste remboursé sur l'avoir) ;
  - brouillon avec seulement des paiements annulés → `CANCELLED`, sans numéro ;
  - brouillon sans paiement → supprimé.
- Un brouillon qui porte des paiements ne se supprime jamais (`assertDraftHasNoPayments`).

### Acomptes (historique)

On n'émet plus de facture d'acompte : l'argent reçu avant le séjour se paie sur le brouillon. La route `POST /api/invoices/deposit` et la permission `invoices.issue_deposit` ont été retirées. Ne pas les réintroduire.

Les factures d'acompte déjà émises (`DEPOSIT`, `ACO-…`) restent lues et suivent ces règles jusqu'à la fin de leur séjour :

- elles sont déduites au visa de la facture de séjour ;
- le visa est refusé s'il reste un brouillon d'acompte ou un acompte pas entièrement encaissé ;
- un acompte imputé ne s'encaisse, ne se rembourse et ne s'annule plus séparément : on annule la facture, dont l'avoir porte sur le séjour entier.
- **transfert** (bouton « Transférer l'acompte sur la facture » du brouillon, `transferDepositsToStayInvoice`) : les encaissements de l'acompte deviennent des paiements du brouillon (même date, moyen, trésorerie), l'acompte reçoit `transferredToInvoiceId` et ne bouge plus. Aucune écriture : le 411000 de l'acompte est déjà soldé, l'argent attend en 419100 comme une avance du brouillon. Refusé si l'acompte n'est pas encaissé exactement à son montant.

`receiveDeposit` ne sert plus qu'aux tests (`tests/helpers/legacyDeposit.ts`).

### Rapports

- **Avances en cours** (`getOutstandingDeposits`, page Rapports) : détail de 419100, acomptes non imputés et avances des brouillons.
- **Bilan, compte de résultat, résumé, export CSV** : `ledger.service.ts`, calculés depuis le grand livre.
- **KPI** : vues SQL `kpi_*` (voir [DONNEES.md](DONNEES.md#vues-sql-kpi)).

## Trésorerie et dépenses

- **Accès par rôle** (`lib/treasuryAccess.ts`, écran `/treasury-access`). Voir et utiliser sont distincts. Un rôle avec des lignes `RoleLedgerAccount` ne voit que les comptes `canView` ; un rôle sans ligne voit tout ; `ledger.access_all_accounts` court-circuite tout. Chaque usage a son drapeau : `canReceivePayments`, `canRefund` (trop-perçu et avoir), `canPayExpenses`, `canTransferFrom`, `canTransferTo`. Un compte coché convient même s'il n'est pas visible ; si aucun n'est coché pour l'usage, tout compte visible convient.
- **Comptes proposés dans un formulaire** : `GET /ledger/usable-accounts` (`useUsableAccounts(usage)`), jamais `/cash-accounts`. Il ne renvoie pas de solde, puisqu'il contient des comptes masqués.
- **Méthode et compte** : un paiement indique le canal (`method`) et la trésorerie réelle (`accountId`). Le formulaire ne propose que les comptes dont `allowedMethods` contient la méthode choisie.
- **Dépense** : compte de charge de la catégorie D / trésorerie C. Sans `expenses.view_all_accounts`, un rôle ne voit que les dépenses payées depuis ses trésoreries visibles, plus celles que la personne a saisies.
- **Annulation d'une dépense** (`voidExpense`, `expenses.void`) : la dépense reste, avec `voidedAt`, l'auteur et le motif, et sort des totaux. L'écriture d'origine est contre-passée (`EXPENSE_VOID`) à la date du jour, donc une clôture validée ne change pas. Une seule annulation possible ; le stock n'est pas touché.
- **Virement** entre trésoreries et **apport** (101000) : écritures `TRANSFER` et `CONTRIBUTION`.

## Clôtures de caisse

Conception : [docs/conception/CAISSES.md](../conception/CAISSES.md). Code : `cashClosing.service.ts`, pages `CashClosings.tsx` et `CashClosing.tsx`.

- Caisses d'espèces uniquement : `isCashAccount` et méthode `CASH`.
- **Arrêt à l'instant du comptage** (`cutoffAt`). Période = ]`cutoffAt` de la dernière clôture `APP` validée, `cutoffAt`]. Le théorique vient toujours du grand livre.
- **Comptage à l'aveugle** : le théorique n'est renvoyé qu'après le comptage, sauf avec `cash.view_expected_before_count`. Un écart non nul exige un commentaire à la soumission.
- **Validation** (`cash.validate`) : montants figés, écart passé en écriture `CASH_ADJUSTMENT` datée de `cutoffAt` (658000 manquant / 758000 excédent). Une clôture validée n'est jamais rouverte. Un recomptage peut être demandé avant.
- **Une clôture par caisse et par jour** (`@@unique([accountId, businessDate])`). La date de journée est calculée en heure d'Antananarivo (`lib/businessDay.ts`), jamais en UTC.
- **Clôtures importées** (`source = IMPORT`, rapports de gérance) : indicatives, en lecture seule, sans écriture comptable, jamais prises comme arrêt précédent d'une clôture `APP`.

## Inventaire

Conception : [docs/conception/INVENTAIRE.md](../conception/INVENTAIRE.md). Code : `inventory.service.ts`, `inventoryMovement.service.ts`, `inventoryCount.service.ts`.

- **Inventaire global** : une quantité par article pour tout l'hôtel, sans emplacement.
- **Variantes** dans la même table (`parentId`, un seul niveau). Exemple : « rouge » sous « Drap 2 places », affiché « Drap 2 places — rouge ». Seuls les articles sans variante active et les variantes portent une quantité. La quantité d'un parent est la somme de ses variantes, calculée à la lecture.
- **Premières variantes** d'un article qui a déjà une quantité : elles doivent la répartir entièrement, par des mouvements `RECLASSIFICATION` de somme nulle.
- **Journal immuable** : on n'écrit jamais une quantité, on enregistre un mouvement. `applyDelta` est le **seul** point qui écrit `InventoryItem.quantity`, après `lockItems`. Invariant testé : quantité = somme des `delta`.
- **Unicité des noms** (racines entre elles, variantes d'un même parent, sans tenir compte de la casse) : vérifiée par le service sous `LOCK_KEYS.inventoryCatalog`.
- **Permission par type de mouvement** (`PERMISSION_BY_TYPE`) : consommation et casse pour tout le personnel, achat pour l'accueil, perte et rebut pour les responsables. Coûts et valeur masqués sans `inventory.view_value`.
- **Aucune écriture comptable** : les achats restent des dépenses.
- **Inventaires (comptages)** : un seul `IN_PROGRESS` à la fois (`LOCK_KEYS.inventoryCount`). L'ouverture fige une ligne par article mouvementable avec sa quantité théorique. Tout le personnel saisit, un responsable valide. À la validation, l'écart est calculé contre la quantité **au moment de la validation**, pas de l'ouverture, et passé en `ADJUSTMENT` rattaché à l'inventaire. Les lignes non comptées sont sans effet ; un article désactivé ou devenu parent est ignoré.

## Tâches

Conception : [docs/conception/TACHES_LOT1.md](../conception/TACHES_LOT1.md). Code : `task.service.ts`, `lib/taskDue.ts`.

- **Cycle** : à faire, en cours, terminée ou annulée (motif obligatoire, définitif). Chaque action écrit un événement.
- **Portée** : ses tâches, celles de son rôle et celles qu'on a créées ; toutes avec `tasks.view_all`.
- **Tâche d'équipe** : le premier qui la prend l'obtient (verrou de ligne). Il peut la rendre à l'équipe.
- **Saisie à la place d'un employé** (`tasks.manage`) : l'attribution ne change pas, l'historique indique qui a saisi.
- **Réouverture** : par un responsable à tout moment, par l'auteur de la saisie le jour même.
- **Retard** : calculé en heure d'Antananarivo. Sans heure, une tâche est en retard le lendemain de son échéance.
- **Ménage** : une chambre est à nettoyer tant qu'une tâche `CLEANING` est ouverte. Le check-out la crée, urgente si un client arrive le jour même ; annuler le départ l'annule. Une seule ouverte par chambre.
- **Récurrentes** (`taskTemplate.service.ts`) : une tâche au plus par modèle et par jour. Un arrêt du serveur ne se rattrape pas ; une occurrence jamais commencée est remplacée par la suivante.

Conception du ménage et des récurrentes : [docs/conception/TACHES_LOT3.md](../conception/TACHES_LOT3.md).

## Demandes de réservation du site

Code : `websiteRequest.service.ts`, `websiteAuth.service.ts`, `websiteEmail.service.ts`, `websiteProof.service.ts`. Pages : `website/src/components/ReservationPage.astro`, `AccountPage.astro` ; côté personnel, `client/src/pages/WebsiteRequests.tsx`.

### Cycle

```
             client                       personnel                     planificateur
PENDING ───────────────► approve ───► AWAITING_PAYMENT ──► confirm ───► CONFIRMED
   │                        │                │
   ├── reject ──► REJECTED  │                ├── échéance dépassée ──► EXPIRED
   └── cancel (client) ─────┴──► CANCELLED ◄─┘ cancel (client, aucun paiement)
```

1. **Soumission** (`POST /api/public/reservation-requests`) par un client connecté, email vérifié. Plusieurs chambres possibles, mêmes dates pour toutes. Le serveur recalcule les montants depuis les tarifs en base : l'acompte demandé vaut le prix d'une nuit de la composition, le total ce prix multiplié par le nombre de nuits. La soumission est idempotente via `Idempotency-Key`.
2. **Acceptation** (`approve`) : le personnel choisit les chambres physiques. Le service les verrouille, vérifie les conflits, crée un séjour `AWAITING` et son brouillon de facture, puis fixe `expiresAt` = maintenant + le délai choisi, plafonné à la fin du jour d'arrivée. Les instructions de paiement sont copiées sur la demande. Si un client de l'hôtel (`Guest`) existe déjà avec cet email (sans tenir compte de la casse), il est réutilisé. La date d'arrivée ne doit pas être dépassée, et le nombre de chambres choisies doit correspondre exactement à chaque type demandé.
3. **Paiement** hors site. Le client dépose des preuves ; le personnel encaisse l'acompte **sur le brouillon de facture du séjour**.
4. **Confirmation** (`confirm`) : refusée tant que l'acompte encaissé est inférieur à `depositAmount`. Le séjour passe `CONFIRMED`.
5. **Expiration** (`expireRequests`, toutes les minutes et avant chaque acceptation ou confirmation) : une demande `AWAITING_PAYMENT` échue passe en `EXPIRED`, son séjour `AWAITING` est annulé et ses chambres libérées. Le séjour n'est pas libéré si un paiement a été encaissé, mais le code ne cherche ce paiement que sur une facture d'acompte (`kind: 'DEPOSIT'`) visée.

   > **Point ouvert.** Depuis que l'acompte se paie sur le brouillon de séjour, un acompte encaissé sur ce brouillon n'empêche plus l'expiration. Cette expiration n'appelle pas non plus `cancelInvoiceForBooking`, contrairement à l'annulation par le client. À corriger dans `websiteRequest.service.ts: expireRequests`, avec un test.
6. **Annulation par le client** : possible en `PENDING` ou `AWAITING_PAYMENT`, tant qu'aucun paiement n'est enregistré. Le séjour en attente est annulé et les chambres libérées.

Chaque transition, dans sa transaction, insère un email de suivi (outbox) et un événement pour le personnel. L'email est envoyé dans la langue de la demande (`locale`) et pointe vers les pages de cette langue.

### Données personnelles

Coordonnées et preuves de paiement ne sont visibles qu'avec `websiteRequests.view`. Les preuves sont supprimées automatiquement 1 an après le départ prévu, durée annoncée dans la politique de confidentialité (`website/src/i18n/legal.ts`).
