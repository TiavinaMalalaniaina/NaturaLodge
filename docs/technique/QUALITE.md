# Tests, intégration continue et conventions

## Tests du serveur

Vitest + Supertest, contre un **vrai PostgreSQL**. Une base simulée ne prouverait ni les verrous anti double réservation, ni les transactions, ni les contraintes en base.

### Mise en place

```bash
cd server
cp .env.test.example .env.test   # une fois : TEST_DATABASE_URL vers une base locale *_test
npm test                          # ou `make test` depuis la racine
npm run test:watch                # mode interactif
npm run test:typecheck            # typage des tests
```

### Fonctionnement

- **Garde-fous** (`vitest.config.ts`) : refus de démarrer sans `TEST_DATABASE_URL`, ou si le nom de la base ne finit pas par `_test`. `server/.env` n'est jamais lu pour la base, car il peut pointer vers une base distante. SMTP, push et logs sont neutralisés par des variables posées avant tout import.
- **Préparation** (`tests/globalSetup.ts`), une fois par lancement : base créée si besoin, schéma `public` supprimé et recréé, `prisma migrate deploy` comme en production, puis seeds de référence (plan comptable, catégories de dépense, rôles, permissions) et TVA par défaut de 20 %.
- **Entre deux tests** (`tests/helpers/db.ts: resetDb`, en `beforeEach`) : `TRUNCATE … CASCADE` des seules tables métier non vides. Les tables de référence sont conservées.
- **Exécution** : fichiers en série, dans un seul process (`singleFork`, `isolate: false`), car ils partagent une seule base.
- **Application** : les tests importent `app` depuis `src/app.ts`, sans `listen` ni planificateur.

### Aides

| Fichier | Contenu |
| --- | --- |
| `helpers/factories.ts` | `createStaff(role)` (utilisateur + jeton JWT), `createGuest`, `createRoom`, `bookingBody`, `insertBooking(status)` et `insertInvoice(status)` (insertion directe dans un état donné), `checkOutBookingOf` (passe la réservation en `CHECKED_OUT_UNPAID` avant un visa), `day(offset)` |
| `helpers/ledger.ts` | `balance(code)`, `totals()`, `accountId(code)` : contrôles sur le grand livre |
| `helpers/legacyDeposit.ts` | Reproduit une facture d'acompte historique |

### Couverture actuelle

| Dossier | Ce qui est vérifié |
| --- | --- |
| `bookings/` | Double réservation concurrente, statut effectif, liste par défaut, transitions de statut |
| `invoices/` | Cycle de vie (brouillon, visa, annulation), folio du séjour, acomptes historiques, écritures correctrices |
| `cash/` | Clôtures de caisse |
| `inventory/` | Mouvements, variantes, inventaires, seed de démo |
| `tasks/` | Portée, cycle de vie, prise concurrente, échéances |
| `expenses/` | Visibilité des dépenses selon les trésoreries |
| `guests/` | Notes client |
| `auditLogs/` | Journal d'audit |
| `dailyOverview/` | État du jour : séjours, trésorerie, visibilité par rôle |
| `website/` | Session client |
| `websiteRequests/` | Contrôle d'accès, heure d'arrivée |

### Règles

- Toute nouvelle règle métier reçoit un test d'intégration. C'est obligatoire pour tout chemin qui attribue une chambre.
- Un bug corrigé reçoit un test qui le reproduit.
- Les tests de visa passent par un helper qui check-oute d'abord la réservation : le visa manuel d'une facture de séjour est refusé avant le départ.

### Le client et le site

Pas de tests automatisés. Vérifications : `npm run typecheck`, `npm run lint` et `npm run build`, plus les cahiers de recette manuels [CAHIER_DE_TEST_RESERVATIONS.md](../../CAHIER_DE_TEST_RESERVATIONS.md) et [CAHIER_DE_TEST_INVOICE.md](../../CAHIER_DE_TEST_INVOICE.md). Pour une modification visuelle, contrôler l'affichage sur ordinateur et sur mobile.

## Intégration continue

`.github/workflows/`, sur Node 22.

| Workflow | Déclencheur | Étapes |
| --- | --- | --- |
| `server-tests.yml` | PR vers `develop`, `preprod`, `main`, et push sur `develop`, si `server/**` change | Service Postgres 16, `npm ci`, `prisma generate`, `tsc --noEmit`, `test:typecheck`, `npm test` |
| `client-checks.yml` | Idem, si `client/**` change | `npm ci`, `typecheck`, `lint`, `build` |

Le site public n'a pas de workflow : vérifier `npm run build` localement avant une PR qui le touche.

## Conventions de code

### Général

- TypeScript partout, indentation de deux espaces, points-virgules.
- Pas de `any` explicite : typer correctement ou utiliser `unknown`.
- Pas de commentaire, sauf pour un invariant non évident (pourquoi un verrou, pourquoi un ordre).
- Composants React en PascalCase, fonctions en camelCase, hooks préfixés `use`.

### Serveur

- Route : authentification, permission, validation Zod, appel de service. Aucun appel Prisma dans une route.
- Erreur métier : lever une `AppError` (`NotFoundError`, `ConflictError`…), jamais `res.status()` depuis un service.
- Handler toujours enveloppé dans `asyncHandler`.
- Écriture en plusieurs étapes : `prisma.$transaction`. Fonction réutilisable dans une transaction : accepter un `tx`.
- Attribution de chambre : verrou `FOR UPDATE` sur les `Room`, triées par `id`, avant la vérification de conflit.
- Comportement propre à un environnement : `appEnv`, `isPreprod`, `isProduction`, jamais `NODE_ENV`.
- Email : toujours par `send()` de `websiteMail.service.ts`.
- Énumérations Prisma en MAJUSCULES.

### Client

- Appels HTTP centralisés dans `src/api/`, consommés par des hooks dans `src/hooks/`.
- Une mutation invalide toujours les requêtes concernées.
- Aucun texte d'interface en dur : `t('clé')`, clé ajoutée dans les trois langues.
- Classes combinées avec `cn()`.
- Actions masquées selon `can()` (ou les aides `canManage` / `canVoid`).
- Recherche dans une liste : `SearchSelect.tsx`.

### Choses à ne pas réintroduire

| Retiré | Pourquoi |
| --- | --- |
| `RoomType.category` | Redondant avec `RoomType.name` |
| Facture d'acompte (`POST /invoices/deposit`, `invoices.issue_deposit`) | L'acompte se paie sur le brouillon de séjour (accord du comptable) |
| Écriture du statut `CHECKED_OUT` | Scindé en `CHECKED_OUT_UNPAID` / `CHECKED_OUT_PAID` |
| `authorize(...roles)` | Remplacé par `can(permission)` et la matrice en base |
| Rendu de toutes les colonnes de la grille | Virtualisation obligatoire pour les performances |

## Contribution

- **Branches** : partir de `develop`, en `feature/<sujet>` ou `bugfix/<sujet>`. PR vers `develop`, puis `develop` → `preprod` pour la recette, puis `preprod` → `main`.
- **Commits** : préfixes `feat:`, `fix:`, `docs:`, `test:`, `release:`, description courte en français ou en anglais.
- **Pull request** : expliquer le changement de comportement, lister les vérifications faites, joindre des captures pour l'interface. **Signaler explicitement** les migrations, les nouvelles variables d'environnement et les nouvelles permissions.
- **Version** : mettre à jour `version` dans les `package.json` concernés, la version renvoyée par `/health` (`server/src/app.ts`) et [CHANGELOG.md](../../CHANGELOG.md).
- **Secrets** : jamais de fichier `.env` rempli dans le dépôt.
