# NaturaLodge — Hotel Monorepo

Système de gestion hôtelière full-stack. Deux packages dans le même repo : `client/` (React) et `server/` (Express + Prisma).

---

## Structure du projet

```
hotel-monorepo/
├── client/          # React 19 + Vite + TailwindCSS v4
└── server/          # Express + TypeScript + Prisma + PostgreSQL
```

---

## Démarrage

```bash
# Backend (port 4000)
cd server && npm run dev

# Frontend (port 3000)
cd client && npm run dev
```

**Variables d'environnement serveur** (`server/.env`) :
- `DATABASE_URL` — connexion PostgreSQL
- `JWT_SECRET` — clé de signature JWT
- `JWT_EXPIRES_IN` — durée du token (ex: `7d`)
- `PORT` — port du serveur (défaut: 4000)
- `FRONTEND_URL` — origine autorisée pour CORS (défaut: `http://localhost:3000`)

**Variables d'environnement client** (`client/.env`) :
- `VITE_API_URL` — URL de l'API (défaut: `http://localhost:4000/api`)

⚠️ **CORS** : le serveur n'autorise qu'une seule origine (`FRONTEND_URL`, défaut `http://localhost:3000`). `vite preview` (build de prod local) est donc épinglé sur le port 3000 dans `client/vite.config.ts` — sinon il tourne sur 4173 par défaut et tous les appels API sont bloqués silencieusement par le navigateur. Ne peut pas tourner en même temps que `npm run dev` (même port).

### Environnements (`APP_ENV`)
Trois environnements : `development` (local), `preprod` (branche `preprod`, Coolify) et `production` (branche `main`, Coolify). Détail complet dans `ENVIRONNEMENTS.md`.
- `APP_ENV` ≠ `NODE_ENV` : la préprod tourne en `NODE_ENV=production` et se distingue uniquement par `APP_ENV`. Pour un comportement propre à un environnement, tester `appEnv`/`isPreprod`/`isProduction` (`server/src/lib/env.ts`) ou `APP_ENV` (`client/src/lib/appEnv.ts`), jamais `NODE_ENV`.
- `server/src/lib/env.ts` est importé en premier dans `server.ts`. Hors développement, il fait échouer le démarrage si la configuration est dangereuse (secret JWT faible, URLs non https…).
- En préprod, tout email passe par `send()` (`websiteMail.service.ts`) et est redirigé vers `MAIL_REDIRECT_TO` s'il est défini (vide : envoyé au vrai destinataire, pour les démos client). Tout nouvel envoi doit passer par cette fonction.
- Le seed de démo (`prisma/seed.ts`) est bloqué si `APP_ENV=production`.

---

## Docker (optionnel)

Un `docker-compose.yml` à la racine lance Postgres + server + client dans des conteneurs (utile pour tester la stack complète sans installer Postgres localement). Un `Makefile` à la racine expose les commandes courantes — `make help` liste tout.

```bash
make up            # build + démarre db + server + client (docker)
make down          # arrête les conteneurs (données conservées)
make seed          # seed la base (conteneur)

make install       # npm install client + server (local, sans docker)
make dev-server    # serveur en local, hot-reload (port 4000)
make dev-client    # client en local, hot-reload (port 3000)
```

- Le client est servi par nginx en prod (`client/Dockerfile`, `client/nginx.conf`), qui proxy `/api/*` vers le service `server`.
- Le site public (`website/`) suit le même principe : son nginx relaie `/api/public/*` vers `API_UPSTREAM`, et `PUBLIC_API_URL` vaut `/api/public` par défaut. Le cookie de session client est `SameSite=Lax` et suppose que le site et l'API sont sur le même site : ne jamais faire pointer le site vers une API sur un autre domaine.
- `SITE_URL` (build arg du site, alimenté par `WEBSITE_URL` / `PREPROD_WEBSITE_URL` dans les compose) devient le `site` d'Astro : sans lui, ni aperçu de partage (`og:image`, `og:url`) ni hreflang, qui exigent des URLs absolues.
- Le serveur applique les migrations Prisma automatiquement au démarrage du conteneur (`prisma migrate deploy`).
- Préprod : `docker-compose.preprod.yml`, déployé comme ressource « Docker Compose » Coolify (variables : `.env.preprod.example`). Stack isolée de la prod : réseau et volumes propres, identifiants obligatoires, base et API jamais exposées, emails redirigés vers `MAIL_REDIRECT_TO` s'il est défini. Voir `ENVIRONNEMENTS.md`.
- Sous Windows sans Git Bash configuré comme `SHELL` de `make`, les recettes s'exécutent via `cmd.exe` : éviter `trap`/`&`/`wait`/`awk` dans le Makefile (syntaxe POSIX indisponible).

### Monitoring (VPS de production)

`docker-compose.monitoring.yml` (séparé de `docker-compose.yml`) : Prometheus + Grafana + Loki/Promtail + node-exporter + cAdvisor + postgres-exporter + nginx-exporter + Uptime Kuma. Se raccroche au réseau nommé `naturalodge-network` (déclaré dans `docker-compose.yml`) pour scraper `server`/`db`/`client` par leur nom de service. Voir `monitoring/README.md` pour le détail (accès aux dashboards, rétention, alertes).

- Le serveur expose `GET /metrics` (Prometheus, `server/src/middleware/metrics.ts` — latence/throughput/erreurs par route, métriques Node par défaut) et journalise les requêtes Prisma lentes (`server/src/lib/prisma.ts`, seuil `SLOW_QUERY_THRESHOLD_MS`, 200ms par défaut) — jamais exposé publiquement, uniquement scrapé via `naturalodge-network`.
- Logs structurés JSON via `server/src/lib/logger.ts` (pino) + `pino-http` — consommés par Promtail → Loki, cherchables dans Grafana.
- `make monitoring-up` / `make monitoring-down` / `make monitoring-logs`.

---

## Stack technique

### Client
- **React 19** + React Router v7 + TypeScript 5.8
- **Vite 6** — bundler, port 3000
- **TailwindCSS v4** — utility-first CSS
- **TanStack Query v5** — fetch/cache/mutations (`useQuery`, `useMutation`)
- **Axios** — client HTTP centralisé dans `src/api/client.ts`
- **motion/react** (Framer Motion v12) — animations
- **i18next** + react-i18next — internationalisation (EN / FR / MG), français par défaut
- **lucide-react** — icônes
- **vite-plugin-pwa** — PWA installable (manifest + service worker généré au build). Cache uniquement les assets statiques buildés (JS/CSS/HTML/icônes) via Workbox `generateSW` — aucun cache sur `/api/*`, les données restent temps réel. Icônes sources dans `client/public/` (générées depuis `pwa-source.svg`). Le SW ne s'active qu'en build de prod (`vite preview` ou déploiement), jamais en `npm run dev`.

### Serveur
- **Express 4** + TypeScript 5.8
- **Prisma 7** — ORM PostgreSQL
- **Zod** — validation des requêtes
- **bcryptjs** — hachage mots de passe
- **jsonwebtoken** — auth JWT Bearer

---

## Architecture client

### Couche API (`src/api/`)
Chaque fichier exporte des fonctions async qui appellent `api` (instance axios). Les enums backend (MAJUSCULES) sont normalisés en minuscules côté client.

```
src/api/
├── client.ts       # Instance axios + intercepteur 401 → /login (exclut /auth/login lui-même,
│                   # sinon un mauvais mot de passe déclenche un reload au lieu d'afficher l'erreur)
├── bookings.ts
├── guests.ts
├── invoices.ts
├── rooms.ts
├── roomTypes.ts
└── staff.ts
```

### Hooks (`src/hooks/`)
Un hook par ressource, basé sur TanStack Query. Pattern : `useXxx()` pour les listes/détail, `useCreateXxx()` / `useUpdateXxx()` pour les mutations.

```
src/hooks/
├── useBookings.ts     # useBookings, useUpdateBookingStatus
├── useGuests.ts
├── useInvoices.ts     # useInvoiceByBooking, useGenerateInvoice, useRecordPayment, useVoidPayment
├── useRooms.ts
├── useRoomTypes.ts
├── useStaff.ts
└── useDebounce.ts
```

### Pages (`src/pages/`)
```
Dashboard.tsx        # Métriques temps réel
Reservations.tsx     # Grille planning + vue liste + calendrier
NewReservation.tsx   # Création de réservation (page, pas une modal) — /reservations/new
BookingDetail.tsx    # Détail réservation — /reservations/:id
Guests.tsx
GuestProfile.tsx
Rooms.tsx
RoomDetail.tsx
Invoices.tsx
InvoiceView.tsx      # Affichage + génération + paiements de facture (page) — /invoices/:bookingId
Staff.tsx
Settings.tsx
Login.tsx
```

Convention : les flux « création / consultation d'un document complet » (nouvelle réservation, facture) sont des **pages dédiées**, pas des modals — plus d'espace, impression propre (`InvoiceView.tsx` a son propre CSS `@media print` + classe `.no-print` sur le shell `AppLayout`), navigation cohérente avec le reste de l'app. Réservé aux dialogues d'action courte (confirmation, formulaire rapide).

### Composants clés
- `AppLayout.tsx` — shell global (sidebar + topbar + `<Outlet>`)
- `ReassignRoomModal.tsx` — réassignation de chambre
- `ReservationCalendar.tsx` — vue calendrier mensuel
- `QueryLoader.tsx` — `<PageLoader>` et `<PageError>` communs
- `ProtectedRoute.tsx` — redirection si non authentifié
- `AddGuestModal.tsx` — création rapide de client (modal imbriquée dans `NewReservation.tsx`)

### Internationalisation
Fichiers de traduction dans `src/locales/{en,fr,mg}.json`. Toujours utiliser `t('clé')` — ne jamais hardcoder les labels UI.

---

## Architecture serveur

Deux couches : **routes (HTTP) → services (métier + Prisma)**. Pas de couche repository — Prisma est déjà l'abstraction d'accès aux données pour une seule base Postgres, un repository par-dessus n'ajouterait que de l'indirection.

```
src/
├── routes/       # parse Zod → asyncHandler(appel service) → res.json. Aucun appel Prisma direct.
├── services/     # logique métier + tous les appels Prisma. Un fichier par domaine.
├── validation/   # schémas Zod par domaine (auth, booking, guest, invoice, roomType, room, staff)
├── errors/       # AppError + sous-classes (NotFoundError, ConflictError, ForbiddenError, UnauthorizedError)
├── middleware/   # auth.ts, asyncHandler.ts, errorHandler.ts
└── lib/          # prisma.ts, roomStatus.ts, scheduler.ts
```

Toutes les routes sont protégées par `authenticate`. La plupart nécessitent en plus `can(permissionKey)`.

```
/api/auth        # POST /login, GET + PATCH /me, POST /me/password
/api/rooms       # CRUD chambres
/api/room-types  # CRUD types de chambre
/api/bookings    # CRUD réservations + PATCH /:id/status + PATCH /:id/reassign
/api/guests      # CRUD clients
/api/invoices    # Génération + paiements
/api/staff       # CRUD staff
/api/inventory   # Catégories, articles + variantes, mouvements de stock
/api/cash-closings # Clôtures de caisse : ouverture, comptage, soumission, validation, rapport journalier
/api/daily-overview # Réservations, trésorerie et dépenses d'une journée, selon les permissions du rôle
/api/tasks       # Tâches du personnel : mes tâches, liste, cycle de vie, commentaires
/api/task-templates # Tâches récurrentes : modèles, pause, reprise
/api/settings    # GET (tout le personnel) / PATCH (`settings.manage`, ADMIN) : réglages de l'hôtel
```

### Middleware auth
- `authenticate` — vérifie le token JWT Bearer, relit le compte en base (statut, rôle, `tokenVersion`), injecte `req.user`. Le rôle ne vient jamais du jeton ; incrémenter `User.tokenVersion` ferme toutes les sessions du compte
- `can(permissionKey)` — vérifie que le rôle de `req.user` a la permission demandée, via la matrice `Permission`/`RolePermission` en base (cache mémoire, voir `lib/permissions.ts`) — remplace l'ancien `authorize(...roles)` codé en dur, configurable sans redéploiement depuis l'écran `/permissions` (ADMIN uniquement)
- **Nouvelle permission** : la déclarer dans `prisma/seedPermissions.ts` **et** ajouter une migration SQL idempotente (`INSERT ... ON CONFLICT DO NOTHING` sur `Permission` + `RolePermission`, voir `20261109110000_add_website_requests_view_permission`). Le seed n'est jamais rejoué en prod ; seule la migration (`migrate deploy` au démarrage du conteneur) l'y fait arriver.

### Gestion des erreurs (`errors/`, `middleware/asyncHandler.ts`, `middleware/errorHandler.ts`)
Chaque handler de route est enveloppé dans `asyncHandler(...)`, qui capture les rejets de promesses et les transmet à `errorHandler` (monté en dernier dans `server.ts`) — **Express 4 ne rattrape pas nativement les rejets async**, sans ce wrapper une seule requête invalide plante tout le process. Les services lèvent des `AppError` (`NotFoundError`, `ConflictError`, `ForbiddenError`, `UnauthorizedError`) que `errorHandler` traduit en réponse JSON avec le bon code HTTP ; les erreurs Prisma connues (P2025/P2002/P2003) sont aussi mappées en filet de sécurité. Un `process.on('unhandledRejection', ...)` couvre le code hors cycle de requête (ex. `lib/scheduler.ts`).

### Transactions
Les écritures multi-étapes non atomiques passent par `prisma.$transaction` : création de réservation (vérification de conflit + create + statut chambres), réassignation (idem + recalcul montant/dates), génération de facture (vérification d'existence + génération du numéro + create), paiement (create/update + resynchronisation du statut facture). `lib/roomStatus.ts` accepte un client Prisma optionnel (`tx`) pour participer à ces transactions.

⚠️ **Double booking** : sous READ COMMITTED, une vérification de conflit dans une transaction ne suffit pas — deux transactions concurrentes peuvent la passer toutes les deux. Toute écriture qui occupe une chambre (création, acceptation d'une demande du site, réassignation, ajout de chambre, retour d'un statut terminal vers un statut actif comme « Annuler l'annulation ») verrouille d'abord les lignes `Room` concernées (`SELECT ... FOR UPDATE`, triées par `id` pour éviter les interblocages) puis vérifie les conflits. À reproduire dans tout nouveau chemin qui attribue une chambre.

### Validation
Toutes les entrées sont validées avec **Zod** avant toute opération métier, schémas centralisés dans `validation/*.schema.ts`. Pattern dans les routes :
```ts
const parsed = xxxSchema.safeParse(req.body);
if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
res.json(await xxxService.someMethod(parsed.data));
```

---

## Schéma Prisma

Modèles principaux :
- `User` — staff (rôles : ADMIN, MANAGER, GERANT, HOUSEKEEPING)
- `Guest` — clients hôtel
- `GuestNote` — notes sur un client
- `RoomType` + `Room` + `RoomFeature` — catalogue chambres
- `Booking` + `BookingRoom` — réservations
- `Invoice` + `InvoiceItem` + `Payment` — facturation
- `HotelSettings` — réglages de l'hôtel (ligne unique `id = "default"`, `defaultTaxRate` : TVA de la facture de séjour). Ligne absente = valeurs par défaut (`settings.service.ts`).

Commandes utiles :
```bash
cd server
npm run db:migrate    # prisma migrate dev
npm run db:generate   # prisma generate (après modif schema)
npm run db:seed       # seed données de démo
npm run db:studio     # interface visuelle Prisma Studio
```

---

## Logique métier importante

### Statuts de réservation
Les bookings ont un `status` DB (`CONFIRMED`, `CHECKED_IN`, `AWAITING`, `CANCELLED`, `CHECKED_OUT_UNPAID`, `CHECKED_OUT_PAID`, `CLOSED`, + `CHECKED_OUT` legacy conservé pour les lignes historiques mais plus jamais écrit) et un `effectiveStatus` calculé côté serveur (`booking.service.ts: computeEffectiveStatus`) :
- `upcoming` — confirmé, arrivée future
- `due_checkin` — arrivée aujourd'hui, pas encore checké
- `in_progress` / `overdue` — actuellement en séjour / départ dépassé sans checkout
- `checked_out_unpaid` / `checked_out_paid` — terminé, selon que la facture est soldée ou non au moment du check-out
- `closed` — clôturé définitivement (voir ci-dessous)
- `cancelled`

Mapping dans `client/src/lib/bookingStatus.ts`.

Le check-out (`PATCH /:id/status` avec `status: 'CHECKED_OUT'`, `can('bookings.update_status')`, FRONT_DESK) ne persiste jamais `CHECKED_OUT` littéralement : le service résout vers `CHECKED_OUT_UNPAID` ou `CHECKED_OUT_PAID` selon la facture au moment du geste. Un paiement enregistré ou annulé après coup (`invoice.service.ts: addPayment`/`voidPayment`) resynchronise automatiquement ce statut via `resyncCheckoutPaymentStatus` — jamais `CLOSED`, qui est final. La clôture (`PATCH /:id/close`, `can('bookings.close')`, ADMIN/MANAGER uniquement) n'est possible que depuis `CHECKED_OUT_PAID` (409 sinon).

`server/src/lib/bookingStatus.ts` centralise `TERMINAL_STATUSES` (tous les statuts où une chambre n'est plus occupée) — à réutiliser plutôt que de recopier la liste dans une nouvelle vérification de conflit.

### Liste des réservations — filtre par défaut
`GET /api/bookings` (`server/src/routes/bookings.ts`) exclut par défaut `CANCELLED`/`CHECKED_OUT_PAID`/`CLOSED` — sauf si un `status` explicite ou une `search` est fourni. `CHECKED_OUT_UNPAID` reste visible tant qu'il reste un paiement à suivre. Combiné au tri par défaut (`arrival asc`), ça fait remonter en premier les séjours en cours/en retard puis à venir, sans jamais montrer les anciennes réservations clôturées ou soldées tant qu'on ne cherche pas explicitement. Ne pas retirer cette exclusion sans réintroduire un tri custom, sinon les vieilles réservations (les plus anciennes en date d'arrivée) redominent la première page.

### Facturation
- Taux de TVA par défaut : `HotelSettings.defaultTaxRate`, réglé par un ADMIN dans `Settings.tsx`. Appliqué à la facture de séjour créée avec la réservation ; ajustable ensuite facture par facture (`PATCH /invoices/:id` `taxAmount`).
- `POST /api/invoices/generate` ne sert plus qu'aux réservations antérieures à la création automatique (sinon il renvoie le brouillon existant) ; sans `taxRate`, il prend le taux des réglages.
- L'échéance (`dueAt`) est fixée automatiquement au jour de génération, non visible dans l'UI

### Le brouillon de facture est le folio du séjour
- **Créé avec la réservation**, dans la même transaction (`invoiceService.ensureStayInvoice` : création, acceptation d'une demande du site, réactivation d'une réservation annulée, check-out d'une réservation qui n'en avait pas). Une réservation a toujours une facture de séjour ouverte, sauf annulée.
- **L'argent du séjour s'encaisse sur le brouillon** : caisse D / **419100** C (avance reçue), pas 411000 — il n'y a pas encore de créance. Au visa du check-out, `validateInTx` rapproche ces avances (419100 D / 411000 C) en plus de déduire les anciens acomptes. Après le visa, ce sont des encaissements ordinaires.
- Annuler un paiement du brouillon contre-passe sur 419100 avant le visa, sur 411000 après. Paiement, annulation de paiement et visa verrouillent la ligne `Booking` (`lockBooking`) : jamais d'avance reçue pendant un visa sans être rapprochée.
- **Statut de paiement d'un brouillon** = paiements du brouillon + acomptes non imputés, contre le total (`syncInvoiceStatus`, miroir client `invoiceBalance(invoice, pendingDeposits)`). C'est lui que lit `computePaymentStatus`, donc le bouton Check-out d'un GERANT (`canCheckOutBooking`).
- **Annulation de la réservation** (`cancelInvoiceForBooking`) : brouillon ayant reçu de l'argent → visé puis annulé par un avoir (part retenue 708500, reste remboursé sur l'avoir) ; seulement des paiements annulés → marqué `CANCELLED` sans numéro ; aucun paiement → supprimé. Un brouillon qui porte des paiements ne se supprime jamais (`assertDraftHasNoPayments`).
- « Avances en cours » (`getOutstandingDeposits`, `Reports.tsx`) détaille 419100 : acomptes non imputés **et** avances des brouillons.

### Acomptes (factures d'acompte, historique)
**On n'émet plus de facture d'acompte** (accord du comptable) : l'argent reçu avant le séjour se paie sur le brouillon (voir ci-dessus). La route `POST /api/invoices/deposit` et la permission `invoices.issue_deposit` sont retirées ; l'« acompte attendu / reçu » de la réservation (`getDepositStatus`) compte ces paiements. Ne pas réintroduire de création d'acompte.
Les factures d'acompte déjà émises restent lues et suivent les règles ci-dessous jusqu'à la fin de leurs séjours. `invoice.service.ts: receiveDeposit` ne sert plus qu'aux tests, via `tests/helpers/legacyDeposit.ts`, pour reproduire ces acomptes. Un acompte a été créé, visé et encaissé en un seul geste : il n'existe jamais d'acompte visé mais impayé, et `/validate` refuse un brouillon d'acompte.
- Au visa de la facture STANDARD, chaque acompte non annulé est déduit (ligne négative, 419100 → 411000) et rattaché via `Invoice.appliedToInvoiceId`. Le visa est refusé s'il reste un brouillon d'acompte ou un acompte pas entièrement encaissé.
- Une fois la facture visée, plus d'acompte : l'argent se paie sur la facture. L'encaissement d'un acompte et le visa verrouillent la ligne `Booking` (`FOR UPDATE`) pour ne pas se croiser.
- Un acompte imputé ne s'encaisse, ne se rembourse et ne s'annule plus séparément : on annule la facture. Son avoir porte sur le séjour entier (net + acomptes imputés).
- **Transfert sur le brouillon** (`POST /invoices/:id/deposits/transfer`, `invoices.record_payment`, bouton sur `InvoiceView.tsx`) : `transferDepositsToStayInvoice` rattache les paiements des acomptes au brouillon du séjour (`Payment.invoiceId`) et pose `Invoice.transferredToInvoiceId`. Aucune écriture : 411000 du visa de l'acompte est déjà soldé par ses encaissements, l'argent reste en 419100 comme une avance du brouillon. Refusé si un acompte n'est pas encaissé au centime près (reste dû ou trop-perçu bloqué sinon). Un acompte transféré n'est plus imputé, encaissé, remboursé ni annulé, et sort des « Avances en cours ».

### Une facture par séjour : elle suit le séjour, même visée
- **Visa automatique au check-out** (`booking.service.ts: updateStatus` → `invoiceService.validateInTx`) : la facture est émise au départ, créance / chiffre d'affaires / TVA constatés à la fin de la prestation. **Jamais avant** : le visa manuel (`invoices.validate`) d'une facture STANDARD est refusé (409) tant que la réservation n'est pas check-outée (`CHECKED_OUT_STATUSES`, `lib/bookingStatus.ts`) — il ne sert qu'à une facture générée après le départ. Avant le départ, l'argent s'encaisse sur le brouillon. Les tests visent via un helper `validate` qui passe d'abord la réservation en `CHECKED_OUT_UNPAID` (`checkOutBookingOf`).
- **La facture suit toujours le séjour** (`syncInvoiceWithBooking`, appelée après toute mutation de chambres / dates / suppléments) : lignes de séjour réécrites, remises % et TVA recalculées au taux effectif. Sur une facture visée, la variation passe une écriture correctrice (706000 / 709000 / 4457000 contre 411000). Seules les lignes `source: BOOKING` à total positif sont réécrites : les déductions d'acompte des anciennes factures (`BOOKING` négatif) ne sont jamais touchées.
- **Modifiable à la main, même visée** (lignes, remises, TVA) : écriture correctrice à chaque variation (`applyInvoiceItemDelta`, `update`).
- **Annulation** : avoir d'annulation. La part retenue HT (`Invoice.retainedAmount`) est reclassée de 706000 vers 708500 au visa de l'avoir ; sa TVA reste collectée.

### Soldes, avoirs et trop-perçu
`invoice.service.ts: balanceOf` (miroir client `invoiceBalance`) : dû = montant − avoirs visés ; trop-perçu = encaissé − dû − déjà rendu par les avoirs. Encaissé inclut les acomptes imputés.
- Un avoir rend au plus le trop-perçu du document crédité (`refundableOn`), et passe `PAID` (« Soldé ») quand plus rien n'est à rendre.
- Un trop-perçu (paiement en trop, séjour réduit après paiement) se rend par `POST /invoices/:id/refunds` : paiement **négatif** sur le document (411000 au débit, trésorerie au crédit). Toutes les sommes de paiements sont donc nettes.
- Tout mouvement resynchronise le document et ses avoirs (`syncDocumentAndRelated`).

### Filtrage des chambres — par RoomType uniquement
Le champ `category` (enum `RoomCategory`) a été entièrement retiré du modèle `RoomType` (redondant avec `RoomType.name`) — supprimé du schéma Prisma, des routes serveur, des DTOs client et de tous les badges/formulaires d'affichage. Le filtrage et la catégorisation des chambres se font uniquement via `RoomType.name` (`useRoomTypes()`). Ne pas réintroduire un champ `category` séparé.

### Grille de réservation (performance)
La vue grille dans `Reservations.tsx` virtualise les colonnes horizontalement : seules les colonnes visibles ± 50 jours sont rendues. Les réservations sont pré-indexées par chambre via `bookingsByRoomId` (Map). Ne pas revenir à un rendu de toutes les colonnes.

### Inventaire
Inventaire **global** (une quantité par article pour tout l'hôtel, pas d'emplacements) ; conception et lots suivants dans `docs/conception/INVENTAIRE.md`.
- **Variantes dans la même table** : `InventoryItem.parentId` (« rouge » sous « Drap 2 places », affiché « Drap 2 places — rouge »), un seul niveau. Seuls les articles sans variante active et les variantes portent une quantité et des mouvements ; la quantité d'un parent est la somme de ses variantes, calculée à la lecture.
- **Journal immuable** (`InventoryMovement`) : on ne modifie jamais une quantité, on enregistre un mouvement. `inventoryMovement.service.ts: applyDelta` est le **seul** point qui écrit `InventoryItem.quantity`, après `lockItems` (`FOR UPDATE`, ids triés) ; un `CHECK` en base interdit toute quantité négative. Invariant testé : quantité = somme des `delta`.
- Les premières variantes d'un article qui a déjà une quantité doivent la répartir entièrement (mouvements `RECLASSIFICATION`, somme nulle).
- Unicité des noms (racines entre elles, variantes d'un même parent, insensible à la casse) vérifiée par le service sous `LOCK_KEYS.inventoryCatalog` — pas d'index partiel, que Prisma supprimerait.
- Permission par type de mouvement (`PERMISSION_BY_TYPE`) : consommation et casse pour tout le personnel (HOUSEKEEPING compris), achat pour l'accueil, perte et rebut pour les responsables. Coûts et valeur masqués sans `inventory.view_value`.
- Aucune écriture comptable : les achats restent des Dépenses.
- **Inventaires (comptages)** — `inventoryCount.service.ts`, page `InventoryCount.tsx` (`/inventory/counts/:id`) : un seul `IN_PROGRESS` à la fois (`LOCK_KEYS.inventoryCount`). L'ouverture fige une ligne par article mouvementable avec sa quantité théorique ; tout le personnel saisit (`inventory.count`), un responsable valide (`inventory.validate_count`). À la validation, l'écart = compté − quantité **au moment de la validation** (pas à l'ouverture), passé en mouvement `ADJUSTMENT` rattaché à l'inventaire (`countId`) ; lignes non comptées sans effet, article désactivé ou devenu parent ignoré. Saisie et validation verrouillent la ligne `InventoryCount` (`FOR UPDATE`) : jamais de saisie pendant une validation, jamais de double validation.

### Clôtures de caisse
Conception dans `docs/conception/CAISSES.md` ; `cashClosing.service.ts`, pages `CashClosings.tsx` (`/treasury/closings`) et `CashClosing.tsx`.
- Caisses d'espèces uniquement (`isCashAccount` + méthode `CASH`). Arrêt à **l'instant du comptage** (`cutoffAt`) ; période = ]`cutoffAt` de la dernière clôture `APP` validée, `cutoffAt`]. Le théorique vient toujours du grand livre.
- Comptage à l'aveugle : le théorique n'est renvoyé qu'après le comptage, sauf `cash.view_expected_before_count`. Écart non nul : commentaire obligatoire à la soumission.
- Validation (`cash.validate`) : montants figés, écart passé en `CASH_ADJUSTMENT` daté de `cutoffAt` (658000 manquant / 758000 excédent). Une clôture validée n'est jamais rouverte.
- Une clôture par caisse et par jour (`@@unique([accountId, businessDate])`), date de journée calculée en heure d'Antananarivo (`lib/businessDay.ts`), jamais en UTC.
- Clôtures `source = IMPORT` (rapports Messenger, `scripts/gerance/`) : **indicatives**, lecture seule, aucune écriture comptable, jamais prises comme arrêt précédent d'une clôture `APP`. Les données réelles de gérance ne sont jamais versionnées.

### Comptes du personnel
`staff.service.ts`, pages `Staff.tsx`, `StaffDetail.tsx`, `NewStaff.tsx` et `Account.tsx` (`/account`, son propre compte via `/api/auth/me`).
- Règles centralisées dans `actionsFor` ; chaque membre est renvoyé avec `actions`, que le client affiche sans rejouer les règles.
- Seul un rôle qui a `permissions.manage` modifie un compte d'un tel rôle, ou attribue ce rôle. Personne ne change son propre rôle ou statut. Il reste toujours un administrateur actif (`LOCK_KEYS.staff`).
- Un compte qui a déjà servi ne se supprime pas, il se désactive (les clés étrangères en `SET NULL` effaceraient l'auteur de ses saisies).
- Mot de passe provisoire généré côté client, affiché une seule fois, à changer à la connexion suivante (`isFirstLogin`).

### Annulation d'une dépense
`expense.service.ts: voidExpense` (`expenses.void`) : une dépense ne se modifie ni ne se supprime. L'annulation contre-passe les lignes de l'écriture d'origine (`EXPENSE_VOID`, datée du jour) et renseigne `voidedAt`. Tout nouveau total calculé depuis la table `Expense` doit filtrer `voidedAt: null`.

### Accès à la trésorerie
`lib/treasuryAccess.ts`, page `TreasuryAccess.tsx` (`/treasury-access`), table `RoleLedgerAccount`. **Voir** un compte (`canView` : solde, relevé, clôture) et l'**utiliser** (encaisser, rembourser, dépenses, virements) sont deux droits distincts : un usage coché vaut même sur un compte masqué.
- Contrôler une opération avec `assertCanUseCashAccount(rôle, compte, usage)`, une lecture avec `assertCanViewCashAccount`.
- Les formulaires de paiement utilisent `useUsableAccounts(usage)`, jamais `useCashAccounts`. `/ledger/usable-accounts` contient des comptes masqués : ne jamais y ajouter de solde.

### État du jour
`dailyOverview.service.ts`, page `DailyOverview.tsx` (`/daily`) : réservations, trésorerie et dépenses d'une journée (heure d'Antananarivo). Une seule route sans `can` : chaque partie vérifie sa propre permission et vaut `null` sans elle ; comptes et dépenses suivent `lib/treasuryAccess.ts`. Toute nouvelle partie doit faire de même.

### Journal d'audit
`middleware/auditLog.ts` enregistre toute requête qui modifie des données ; `lib/auditActions.ts` la traduit en action lisible **à la lecture**. Toute nouvelle route `POST`/`PATCH`/`PUT`/`DELETE` doit y avoir sa règle, et son libellé `auditLog.actions.*` en fr/en/mg (test `auditActions.test.ts`). Un nouveau champ de formulaire s'affiche une fois ajouté à `client/src/lib/auditEntry.ts`. Un nouveau champ secret doit être ajouté à `SENSITIVE_KEYS`.

### Tâches
Conception dans `docs/conception/TACHES_LOT1.md` ; `task.service.ts`, pages `Tasks.tsx` (`/tasks`) et `TaskDetail.tsx`.
- `task.service.ts` est le **seul** point qui écrit `Task` et `TaskEvent` : `SELECT ... FOR UPDATE`, contrôle de portée (404) puis d'état (409) ou de droit (403), et exactement un événement par action.
- Règles de transition centralisées dans `isAllowed` ; chaque tâche est renvoyée avec `actions`, que le client affiche sans rejouer les règles.
- Portée : ses tâches, celles de son rôle, celles qu'on a créées ; tout avec `tasks.view_all`. Le `roleId` est relu en base, pas dans le jeton.
- `tasks.view` est donnée par la migration à **tous** les rôles présents en base (rôle du maintenancier créé hors du seed). Un rôle créé ensuite la reçoit dans l'écran Permissions.
- Employés sans téléphone : tâche attribuée au rôle, terminée par la gérante. `completedBy` est l'auteur de la saisie ; l'attribution ne change pas.
- « En retard » est calculé (`lib/taskDue.ts`, heure d'Antananarivo), jamais enregistré.

### Ménage des chambres
Conception dans `docs/conception/TACHES_LOT3.md` ; `task.service.ts`, page `Housekeeping.tsx` (`/housekeeping`).
- Une chambre est « à nettoyer » **si et seulement si** elle a une tâche `kind = CLEANING` ouverte. Pas de statut de propreté enregistré : ne pas en ajouter un, il se désynchroniserait. `Room.status` n'en dépend pas, et une chambre à nettoyer reste réservable.
- `requestCleaning` au check-out, et quand un client installé quitte une chambre (réassignation, retrait) ; `cancelBookingCleaning` quand le départ est annulé. Au plus une tâche ouverte par chambre : toujours verrouiller `Room` avant `Task`.
- Équipe : `HotelSettings.cleaningRoleId` (Paramètres). Non réglée, la tâche est créée non attribuée : un réglage ne doit jamais bloquer un départ.

### Tâches récurrentes
`taskTemplate.service.ts`, pages `TaskTemplates.tsx` (`/tasks/recurring`) et `TaskTemplateForm.tsx`, permission `tasks.manage_templates`.
- `generateDueTasks` (planificateur, chaque minute) ne crée que la tâche **du jour**, en heure d'Antananarivo : verrou sur `TaskTemplate` et contrainte unique (`templateId`, `occurrenceDate`). Une occurrence précédente encore `TODO` est annulée (`superseded`).
- Modifier, suspendre ou supprimer un modèle ne change pas les tâches créées ; la liste de contrôle est copiée dans `TaskChecklistItem`. Cocher un point n'écrit pas de `TaskEvent` (auteur et heure sur le point).

---

## Conventions de code

- Pas de `any` explicite — typer correctement ou utiliser `unknown`
- Pas de commentaires sauf pour les invariants non-évidents
- Les enums Prisma sont en MAJUSCULES ; le client les normalise en minuscules
- Utiliser `cn()` de `src/lib/utils` pour combiner les classes Tailwind
- Les mutations React Query invalident toujours le cache des queries concernées
- Vérifier les droits avec `canManage` / `canVoid` côté client avant d'afficher les actions
- Pas de défilement à l'intérieur d'un formulaire : un formulaire trop long pour une modale devient une page dédiée, et une zone de texte utilise `components/AutoTextarea.tsx`, qui grandit avec son contenu.
- Liste à choix avec recherche : un seul champ, `components/SearchSelect.tsx` (combobox ARIA, options groupables). Jamais un champ de recherche séparé au-dessus d'un `<select>`.

---

## Branches Git

- `main` — branche de production stable
- `develop` — branche d'intégration ; les branches `feature/*` et `bugfix/*` sont mergées ici via PR avant d'être portées sur `main`

---

## Tests (serveur)

Vitest + Supertest contre un **vrai Postgres** : une base simulée ne prouverait ni le verrou anti double booking ni les transactions.

```bash
cd server
cp .env.test.example .env.test   # une fois : TEST_DATABASE_URL vers une base locale *_test
npm test                          # ou `make test`
npm run test:typecheck
```

- La base de test est **supprimée et recréée** à chaque lancement (`tests/globalSetup.ts` : `migrate deploy` + seeds de référence rôles/permissions/plan comptable). `vitest.config.ts` refuse de démarrer si la base ne finit pas par `_test`, et ne lit jamais `server/.env` pour la base, qui peut pointer vers une base distante.
- `tests/helpers/db.ts` (`resetDb`, appelé en `beforeEach`) vide les tables métier et garde les tables de référence. `tests/helpers/factories.ts` crée staff + jeton JWT, clients, chambres, et insère des réservations ou factures directement dans un état donné.
- Les tests importent `app` depuis `src/app.ts` (Express sans `listen` ni scheduler) ; `src/server.ts` ne fait que démarrer.
- CI : `.github/workflows/server-tests.yml` lance tsc et les tests sur chaque PR vers `develop`/`preprod`/`main`.
- Pour toute nouvelle règle métier, en particulier un chemin qui attribue une chambre, ajouter un test d'intégration. Un bug corrigé reçoit un test qui le reproduit.

---

## Commandes de lint/typage

```bash
# Vérification client (aussi exécutée par la CI : .github/workflows/client-checks.yml)
cd client && npm run typecheck   # tsc --noEmit
cd client && npm run lint        # ESLint, dont i18next/no-literal-string : aucun texte UI en dur

# Vérification TypeScript serveur
cd server && npx tsc --noEmit
```
