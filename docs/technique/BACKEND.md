# Architecture du serveur

Code dans `server/src/`. Express 4, TypeScript 5.8, Prisma 7 (adaptateur `@prisma/adapter-pg` sur un pool `pg`), Zod, pino.

## Démarrage

- `src/server.ts` importe d'abord `lib/env.ts`, qui valide la configuration (voir [INSTALLATION.md](INSTALLATION.md#variables-denvironnement)). Il lance ensuite `app.listen` puis le planificateur. Il enregistre aussi `process.on('unhandledRejection')` pour le code hors cycle de requête.
- `src/app.ts` construit l'application Express sans l'écouter. Les tests l'importent directement.

Chaîne des middlewares, dans l'ordre de montage :

1. `trust proxy` (selon `TRUST_PROXY`), pour que `req.ip` soit l'IP du visiteur derrière nginx.
2. `cors` : origines `FRONTEND_URL` et `WEBSITE_URL`, `credentials: true`.
3. `express.json()`.
4. `pino-http` : un log JSON par requête, sauf `/metrics` et `/health`.
5. `metricsMiddleware` : histogramme de latence et compteur de requêtes par route.
6. `auditLogger` : journal d'audit des requêtes mutantes.
7. `/health`, `/metrics`, puis les routeurs `/api/*`.
8. Réponse 404 JSON, puis `errorHandler`, monté en dernier.

## Couches

Deux couches, sans repository :

| Couche | Responsabilité | Interdit |
| --- | --- | --- |
| `routes/` | Authentifier, vérifier la permission, valider l'entrée avec Zod, appeler un service, renvoyer le JSON | Tout appel Prisma direct |
| `services/` | Règles métier, transactions, tous les appels Prisma. Un fichier par domaine | Connaître `req`/`res` (sauf l'authentification du site, qui pose des cookies) |

Prisma est déjà l'abstraction d'accès aux données pour une seule base : un repository n'ajouterait que de l'indirection.

Forme type d'une route :

```ts
bookingsRouter.use(authenticate);

bookingsRouter.post('/', can('bookings.create'), asyncHandler(async (req: AuthRequest, res) => {
  const parsed = bookingSchema.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: parsed.error.flatten() }); return; }
  res.status(201).json(await bookingService.create(parsed.data, req.user!.id));
}));
```

Les routes plus récentes appellent aussi `schema.parse(...)` directement. Une `ZodError` est alors traduite en 422 par `errorHandler`.

### Services par domaine

| Domaine | Services |
| --- | --- |
| Authentification du personnel | `auth.service.ts`, `staff.service.ts`, `role.service.ts`, `permission.service.ts` |
| Hébergement | `room.service.ts`, `roomType.service.ts`, `extra.service.ts` |
| Clients et séjours | `guest.service.ts`, `booking.service.ts` |
| Facturation et finances | `invoice.service.ts`, `payment.service.ts`, `ledger.service.ts`, `expense.service.ts`, `cashClosing.service.ts`, `dailyOverview.service.ts`, `kpi.service.ts`, `settings.service.ts` |
| Inventaire | `inventory.service.ts`, `inventoryMovement.service.ts`, `inventoryCount.service.ts` |
| Tâches | `task.service.ts` |
| Site public | `websiteRequest.service.ts`, `websiteAuth.service.ts`, `websiteEmail.service.ts`, `websiteMail.service.ts`, `websiteEvent.service.ts`, `websiteProof.service.ts`, `websiteSettings.service.ts`, `staffPush.service.ts` |
| Traçabilité | `auditLog.service.ts` |

### Bibliothèque interne (`lib/`)

| Fichier | Rôle |
| --- | --- |
| `env.ts` | Validation de la configuration, exporte `appEnv`, `isPreprod`, `isProduction` |
| `prisma.ts` | Client Prisma unique. Journalise `slow_prisma_query` au-delà de `SLOW_QUERY_THRESHOLD_MS` |
| `logger.ts` | Logger pino JSON, niveau `LOG_LEVEL` |
| `permissions.ts` | Cache mémoire de la matrice rôles × permissions |
| `advisoryLock.ts` | Clés et prise de verrous consultatifs PostgreSQL |
| `documentNumber.ts` | Numérotation annuelle des documents |
| `bookingStatus.ts` | Listes de statuts partagées (`TERMINAL_STATUSES`, `CHECKED_OUT_STATUSES`) |
| `roomStatus.ts` | Mise à jour du statut des chambres. Accepte un client de transaction `tx` |
| `businessDay.ts` | Date de journée en heure d'Antananarivo |
| `treasuryAccess.ts` | Comptes de trésorerie visibles par un rôle |
| `scheduler.ts` | Tâches planifiées |

## Authentification

### Personnel : JWT Bearer

- `POST /api/auth/login` vérifie le mot de passe (bcrypt) et refuse un compte `INACTIVE`. Il renvoie un JWT signé avec `JWT_SECRET`, contenant `{ id, username, role, v }`, où `v` est `User.tokenVersion`. La casse du nom d'utilisateur est ignorée. 8 échecs en 15 minutes pour une même adresse IP et un même compte bloquent la connexion (`lib/loginThrottle.ts`, en mémoire). La réponse contient aussi la liste des permissions du rôle.
- **Première connexion** (`isFirstLogin`) : pas de JWT. Le serveur renvoie `requiresPasswordChange: true` et un jeton de réinitialisation valable 15 minutes. Le client redirige vers `/reset-password`, qui appelle `PATCH /api/auth/reset-password`.
- `authenticate` (`middleware/auth.ts`) lit `Authorization: Bearer …` et relit le compte en base à chaque requête, puis injecte `req.user`. Il répond 401 si le jeton manque, est invalide ou a expiré, si le compte est `INACTIVE`, ou si `v` n'est plus la version courante. Il met aussi à jour `User.lastActiveAt`, au plus une fois toutes les 5 minutes.
- Le client stocke le jeton dans `localStorage` (`naturalodge_token`). Sur tout 401, sauf `/auth/login`, il vide le jeton et renvoie vers `/login`.

Le rôle vient toujours de la base, jamais du jeton : désactiver un compte ou changer son rôle prend effet à la requête suivante. Augmenter `tokenVersion` ferme toutes les sessions du compte (désactivation, réinitialisation ou changement de mot de passe, déconnexion à distance).

### Gestion des comptes

`staff.service.ts: actionsFor` centralise les règles ; le client affiche `actions` sans les rejouer.

- Un compte dont le rôle a `permissions.manage` n'est modifiable, et un tel rôle attribuable, que par quelqu'un qui a aussi cette permission.
- Personne ne change son propre rôle ou statut, ni ne supprime son compte.
- Il reste toujours au moins un administrateur actif, même si deux se désactivent en même temps (`LOCK_KEYS.staff`).
- Un compte qui s'est déjà connecté ne se supprime pas : ses saisies perdraient leur auteur. Il se désactive.

### Clients du site : session par cookie

`websiteAuth.service.ts` :

- Inscription par email et mot de passe, avec confirmation par lien valable 1 heure. Connexion Google OAuth en option (PKCE, état dans un cookie temporaire de 10 minutes).
- Session de 7 jours dans le cookie `naturalodge_customer` : `HttpOnly`, `Secure` en production, `SameSite=Lax`, `Path=/api/public`. Seul le hash SHA-256 du jeton est stocké (`WebsiteSession.tokenHash`), comme pour les jetons d'email.
- Mots de passe hachés avec bcrypt (12 tours). Une connexion sur un compte inexistant compare quand même un hash factice, pour ne pas révéler l'existence du compte par le temps de réponse.
- `checkWebsiteOrigin` refuse les écritures dont l'en-tête `Origin` n'est pas `WEBSITE_URL`.
- Le cookie suppose que le site et l'API sont sur **le même site** : le site appelle l'API par sa propre origine (`/api/public`, relayé par son nginx). Ne jamais faire pointer le site vers une API sur un autre domaine.

## Permissions

- `can(permissionKey)` (`middleware/can.ts`) vérifie que le rôle de `req.user` possède la permission. Sinon : 403.
- La matrice vit en base (`Permission`, `RolePermission`, `Role`). Elle est mise en cache en mémoire dans le process (`lib/permissions.ts`). `invalidatePermissionCache()` est appelé à chaque modification depuis l'écran `/permissions`.
- Le cache est indexé par nom de rôle. Le nom étant relu en base à chaque requête, renommer un rôle ne déconnecte personne.
- Le client reçoit la liste des permissions au login et sur `GET /api/auth/me`. Il masque les actions avec `can()` du contexte d'authentification, mais **le serveur reste la seule autorité**.

Quatre rôles sont créés par le seed. D'autres peuvent être créés depuis l'interface.

| Groupe (seed) | Rôles |
| --- | --- |
| `ALL_STAFF` | ADMIN, MANAGER, GERANT, HOUSEKEEPING |
| `FRONT_DESK` | ADMIN, MANAGER, GERANT |
| `ADMIN_MANAGER` | ADMIN, MANAGER |
| `ADMIN_ONLY` | ADMIN |

Le catalogue complet des permissions et leur répartition initiale sont dans `prisma/seedPermissions.ts`. La permission exigée par chaque route est indiquée dans [API.md](API.md).

**Ajouter une permission** demande deux fichiers :

1. La déclarer dans `prisma/seedPermissions.ts`, pour les bases neuves et les tests.
2. Ajouter une migration SQL idempotente (`INSERT … ON CONFLICT DO NOTHING` sur `Permission` et `RolePermission`), sur le modèle de `20261109110000_add_website_requests_view_permission`. Le seed n'est jamais rejoué en production : seule la migration y amène la permission.

## Gestion des erreurs

- Chaque handler est enveloppé dans `asyncHandler(...)`. Express 4 ne rattrape pas les rejets de promesses : sans ce wrapper, une seule requête en erreur ferait tomber le process.
- Les services lèvent des `AppError` (`errors/AppError.ts`). `errorHandler` les traduit en `{ error, details? }` avec le bon code HTTP.

| Erreur | Code |
| --- | --- |
| `BadRequestError` | 400 |
| `UnauthorizedError` | 401 |
| `ForbiddenError` | 403 |
| `NotFoundError` | 404 |
| `ConflictError` | 409 |
| `ValidationAppError`, `ZodError` | 422 |
| `TooManyRequestsError` | 429 |
| Corps trop volumineux | 413 |
| Prisma `P2025` (introuvable) | 404 |
| Prisma `P2002` (unicité) | 409 |
| Prisma `P2003` (clé étrangère) | 409 |
| Toute autre erreur | 500, message générique, détail dans les logs |

## Transactions et concurrence

Toute écriture en plusieurs étapes passe par `prisma.$transaction`. Les fonctions qui doivent participer à une transaction acceptent un client `tx` (`roomStatus.ts`, `ensureStayInvoice`, `syncInvoiceWithBooking`, `validateInTx`…).

### Verrous de lignes (`SELECT … FOR UPDATE`)

| Ce qui est verrouillé | Quand | Pourquoi |
| --- | --- | --- |
| `Room`, triées par `id` | Création de réservation, acceptation d'une demande du site, réassignation, ajout de chambre, retour d'un statut terminal vers un statut actif | Sous READ COMMITTED, deux transactions peuvent passer la même vérification de conflit. Le verrou empêche la double réservation. Le tri par `id` évite les interblocages |
| `Booking` (`lockBooking`) | Paiement, annulation de paiement, visa de la facture | Jamais d'avance reçue pendant un visa sans être rapprochée |
| `InventoryItem`, ids triés (`lockItems`) | Tout mouvement de stock | Quantité exacte, jamais négative |
| `InventoryCount` | Saisie et validation d'un inventaire | Ni saisie pendant la validation, ni double validation |
| `WebsiteRequest` | Acceptation, confirmation, annulation d'une demande | Transitions d'état sérialisées |

**Tout nouveau chemin qui attribue une chambre** doit verrouiller les `Room` concernées avant de vérifier les conflits, et recevoir un test d'intégration.

### Verrous consultatifs (`pg_advisory_xact_lock`)

`lib/advisoryLock.ts` définit une clé fixe par séquence ou par catalogue : `invoiceNumber`, `journalEntryNumber`, `inventoryCatalog`, `inventoryCount`, `cashClosing`. Le verrou est relâché au commit ou au rollback : il **doit** être pris dans une transaction. L'ordre de prise est toujours `invoiceNumber` puis `journalEntryNumber`.

### Numérotation des documents

`lib/documentNumber.ts` produit des numéros `PRÉFIXE-AAAA-NNNN`, remis à 0001 chaque année. L'année est celle de l'hôtel (`Indian/Antananarivo`), pas celle du conteneur (UTC). Le numéro suit le plus grand déjà émis, sous verrou consultatif.

| Préfixe | Document |
| --- | --- |
| `INV` | Facture de séjour (`STANDARD`) |
| `ACO` | Facture d'acompte (historique, plus émise) |
| `AVO` | Avoir |
| `JE` | Écriture comptable |
| `INV` (table `InventoryCount`) | Inventaire (comptage) |
| `CL` | Clôture de caisse |

Un brouillon de facture n'a pas de numéro. Il en reçoit un au visa, ce qui garantit une séquence sans trou dans l'ordre réel d'émission.

## Tâches planifiées (`lib/scheduler.ts`)

Lancées par `server.ts`, pas par `app.ts`, donc absentes des tests.

| Fréquence | Tâche |
| --- | --- |
| Toutes les 60 s (sans chevauchement) | `expireRequests` : demandes du site `AWAITING_PAYMENT` dont l'échéance est passée → `EXPIRED`, séjour en attente libéré |
| | `processOutbox` : envoi des emails de suivi en attente |
| | `purgeOldEvents` : suppression des événements du site de plus de 30 jours |
| | `purgeExpiredProofs` : suppression des preuves de paiement 1 an après le départ prévu |
| | `processPendingPushes` : envoi des notifications push au personnel |
| Au démarrage, puis chaque nuit à 00:01 | `markArrivalsOccupied` : chambres des arrivées du jour → `OCCUPIED` (hors maintenance) |

Le planificateur tourne dans le process API. Avec plusieurs instances du serveur, chaque tâche s'exécuterait plusieurs fois. Les tâches sont écrites pour le tolérer (états vérifiés sous verrou, outbox avec bail), mais le déploiement prévu reste **une seule instance**.

### Emails (outbox)

- Un changement d'état d'une demande du site insère une ligne `WebsiteEmail` **dans la même transaction** (`enqueueRequestEmail`). Un rollback n'envoie donc jamais d'email.
- `processOutbox` réserve un lot par `UPDATE … RETURNING` avec un bail de 10 minutes, puis envoie. En cas d'échec, il réessaie après 1, 5, 15, 60, 180, 480 puis 1440 minutes, jusqu'à 8 tentatives (environ 2 jours).
- Tout envoi passe par `send()` (`websiteMail.service.ts`). C'est là qu'est appliquée la redirection de préprod (`MAIL_REDIRECT_TO`). Tout nouvel envoi doit passer par cette fonction.

### Notifications du personnel

- `WebsiteEvent` : événement inséré dans la transaction de l'action (nouvelle demande, preuve déposée, expiration…). Les consoles du personnel interrogent `GET /api/website-requests/events?after=…`, avec une fenêtre de 7 jours au plus.
- Push Web (VAPID) : `StaffPushSubscription` par appareil. `processPendingPushes` envoie les événements de moins d'une heure aux membres qui ont `websiteRequests.view` (TTL 6 h, urgence haute).

## Journal d'audit

`middleware/auditLog.ts` enregistre chaque requête `POST`, `PATCH`, `PUT` ou `DELETE` dans `AuditLog` : utilisateur, méthode, chemin, type et id de ressource déduits de l'URL, code de réponse, corps de la requête. Les champs `password`, `newPassword`, `currentPassword` et `token` sont masqués, à tous les niveaux du corps. L'écriture a lieu après la réponse (`res.on('finish')`) : un échec d'audit ne fait jamais échouer la requête. Un fichier envoyé tel quel (preuve de paiement) n'est jamais recopié. Consultation : `GET /api/audit-logs` (`auditLogs.view`).

La ligne reste une requête brute ; sa traduction se fait **à la lecture**, donc aussi pour les lignes anciennes :

- `lib/auditActions.ts` associe chaque route à une clé d'action (`booking_check_out`…), à sa cible et aux éléments cités dans le corps. Le client traduit la clé (`auditLog.actions.*`). **Toute nouvelle route qui modifie des données y a sa règle**, et son libellé en fr/en/mg : `tests/auditLogs/auditActions.test.ts` échoue sinon.
- `lib/auditLabels.ts` retrouve les noms, une requête par type d'élément.
- `AuditLog.labels` fige ces noms au moment de l'action. Pour un `DELETE`, ils sont lus **avant** le traitement, sinon le nom serait perdu.
- `AuditLog.error` garde la raison d'un refus, `resourceId` l'id de l'élément créé (lu dans la réponse), et une connexion réussie est attribuée au compte connecté.

## Site public : protections

- Limitation de débit en mémoire sur tout `/api/public` : 60 requêtes par minute et par IP, 10 000 IP suivies au plus. Réponse 429 au-delà. Elle repose sur une IP correcte, donc sur `TRUST_PROXY`.
- `Cache-Control: no-store` sur toutes les réponses publiques.
- Création de demande idempotente : l'en-tête `Idempotency-Key`, haché avec l'id du client, fait renvoyer la même demande en cas de nouvel envoi.
- Preuves de paiement : corps binaire brut (`express.raw`), 5 Mo maximum, 5 preuves par demande. Le type MIME annoncé doit correspondre à la signature réelle du fichier. Stockage en base (`WebsitePaymentProof.data`).

## Observabilité

- **Logs** : JSON pino sur la sortie standard (`pino-http` pour les requêtes). Promtail les collecte, Loki les stocke, Grafana permet de les chercher. En local, `pino-pretty` est disponible en dépendance de dev.
- **Métriques** : `GET /metrics` (prom-client). `http_request_duration_seconds` (histogramme par route), `http_requests_total`, métriques Node par défaut. La route n'a pas d'authentification : elle ne doit **jamais** être exposée publiquement, seulement interrogée par Prometheus sur le réseau Docker interne.
- **Santé** : `GET /health` renvoie le statut, la version et l'environnement. Uptime Kuma l'utilise.
- **Requêtes lentes** : log `slow_prisma_query` avec durée, requête et paramètres.
