# Installation et configuration

## Prérequis

- Node.js 22 (version utilisée par les Dockerfile et la CI).
- PostgreSQL 16, installé localement ou lancé avec `make db-up`.
- Docker et Docker Compose, si vous voulez la stack complète en conteneurs.
- Sous Windows : Git Bash pour le `Makefile`. Sans `SHELL` configuré, `make` exécute les recettes avec `cmd.exe`. Les recettes évitent donc toute syntaxe POSIX (`trap`, `&`, `wait`, `awk`).

## Démarrage local (sans Docker)

```bash
make install                         # npm install dans client/ et server/
cp server/.env.example server/.env   # puis renseigner DATABASE_URL et JWT_SECRET
cp client/.env.example client/.env

cd server
npm run db:migrate                   # prisma migrate dev
npm run db:seed                      # données de démo (refusé si APP_ENV=production)
npm run dev                          # http://localhost:4000

cd ../client
npm run dev                          # http://localhost:3000

cd ../website
npm ci && npm run dev                # http://localhost:4321
```

Équivalents du `Makefile` : `make dev-server`, `make dev-client`, `make dev` (serveur et client dans le même terminal), `make local-migrate`, `make local-seed`, `make local-studio`. `make help` liste toutes les commandes.

Vérification : `GET http://localhost:4000/health` renvoie `{ "status": "ok", "version": "…", "env": "development" }`.

### Points d'attention

- **CORS.** Le serveur n'autorise que deux origines : `FRONTEND_URL` (défaut `http://localhost:3000`) et `WEBSITE_URL` (défaut `http://localhost:4321`). `vite preview` est donc épinglé sur le port 3000 dans `client/vite.config.ts` : sur le port 4173 par défaut, le navigateur bloquerait tous les appels API sans message clair. `vite preview` et `npm run dev` ne peuvent pas tourner en même temps.
- **Service worker.** La PWA n'est active qu'en build de production (`vite build` puis `vite preview`, ou déploiement), jamais avec `npm run dev`.
- **Site public en local.** Le site appelle l'API directement sur `PUBLIC_API_URL=http://localhost:4000/api/public`. Côté serveur, `API_PUBLIC_URL=http://localhost:4000` sert à construire l'URI de redirection Google.

## Démarrage avec Docker

```bash
make up      # build et démarrage de db + server + client + website
make seed    # données de démo dans le conteneur
make logs    # suivi des logs
make down    # arrêt (les données Postgres sont conservées)
make clean   # arrêt et suppression des volumes : efface la base
```

| Service | Adresse |
| --- | --- |
| client | http://localhost:8081 (`CLIENT_PORT`) |
| website | http://localhost:4321 (`WEBSITE_PORT`) |
| server | http://localhost:4000 |
| db | localhost:5432, utilisateur, mot de passe et base `naturalodge` |

Le conteneur `server` applique `prisma migrate deploy` à chaque démarrage. Le réseau Docker s'appelle `naturalodge-network` : `docker-compose.monitoring.yml` s'y raccroche pour la supervision locale.

## Variables d'environnement

### Serveur (`server/.env`)

`server/src/lib/env.ts` est importé en premier. Il valide la configuration avec Zod. Hors `development`, toute variable manquante ou dangereuse fait échouer le démarrage, avec la liste des problèmes dans les logs.

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `APP_ENV` | hors dev | `development` (défaut), `preprod` ou `production`. Pilote les comportements propres à un environnement |
| `NODE_ENV` | hors dev | Doit valoir `production` en préprod et en production |
| `DATABASE_URL` | oui | Connexion PostgreSQL |
| `DATABASE_SSL` | non | `false` pour désactiver TLS. TLS est aussi désactivé si l'URL contient `localhost` |
| `JWT_SECRET` | oui | Signature des jetons du personnel. Hors dev : 32 caractères minimum, différent de la valeur d'exemple |
| `JWT_EXPIRES_IN` | non | Durée du jeton (`7d`, `1d`…) |
| `PORT` | non | Port d'écoute, 4000 par défaut |
| `FRONTEND_URL` | hors dev | Origine de l'application de gestion (CORS, liens d'email). `https://` obligatoire hors dev |
| `WEBSITE_URL` | hors dev | Origine du site public (CORS, liens d'email, contrôle d'origine). `https://` obligatoire hors dev |
| `API_PUBLIC_URL` | non | Adresse de l'API vue par le navigateur, quand le site l'appelle directement (dev). Vide en préprod et en production |
| `TRUST_PROXY` | non | Proxys de confiance pour `req.ip` : nombre de sauts, liste de sous-réseaux ou `false`. Défaut `loopback, uniquelocal` |
| `LOG_LEVEL` | non | Niveau pino (`info` par défaut, `debug`, `silent`…) |
| `SLOW_QUERY_THRESHOLD_MS` | non | Seuil de journalisation des requêtes Prisma lentes, 200 ms par défaut. `0` journalise tout |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | non | Connexion client « Continuer avec Google ». Vides : bouton masqué |
| `GOOGLE_REDIRECT_URI` | non | Force l'URI de redirection. Sinon : `API_PUBLIC_URL` ou `WEBSITE_URL` + `/api/public/auth/google/callback` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | non | Emails transactionnels. Sans `SMTP_HOST`, aucun email n'est envoyé |
| `MAIL_REDIRECT_TO` | non | Préprod : redirige tous les emails vers cette adresse, sujet préfixé `[PREPROD → destinataire]` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | non | Notifications push du personnel. Générer une fois avec `npx web-push generate-vapid-keys`, ne jamais les changer après mise en service |
| `INIT_ADMIN_USERNAME`, `INIT_ADMIN_EMAIL`, `INIT_ADMIN_PASSWORD` | non | Premier compte ADMIN créé par `seed.init.ts` sur une base neuve |

Modèles : `server/.env.example` (dev), `server/.env.preprod.example`, `server/.env.production.example`, `.env.preprod.example` (préprod en Docker Compose). Ne jamais committer un modèle rempli.

### Application de gestion (`client/.env`)

| Variable | Rôle |
| --- | --- |
| `VITE_API_URL` | URL de l'API. `http://localhost:4000/api` en dev, `/api` dans les conteneurs (relayé par nginx) |
| `VITE_APP_ENV` | `development`, `preprod` ou `production`. Affiche un bandeau hors production et adapte le titre et le manifeste PWA |

Variable d'exécution du conteneur : `API_UPSTREAM`, nom d'hôte du conteneur serveur vers lequel nginx relaie `/api/` (port 4000). Défaut `server`.

### Site public (`website/.env`)

| Variable | Type | Rôle |
| --- | --- | --- |
| `PUBLIC_API_URL` | build | `/api/public` (défaut, relayé par nginx). En dev : `http://localhost:4000/api/public` |
| `SITE_URL` | build | Origine publique (`https://…`). Active `og:image`, `og:url`, hreflang et le sitemap |
| `PUBLIC_APP_ENV` | build | `production` (défaut) ou `preprod`. En préprod : `X-Robots-Tag: noindex` et `robots.txt` en `Disallow` |
| `PUBLIC_UMAMI_WEBSITE_ID` | build | Mesure d'audience Umami, production uniquement. Vide : aucun script chargé |
| `API_UPSTREAM` | exécution | Conteneur serveur vers lequel nginx relaie `/api/public/`. nginx refuse de démarrer si ce nom ne se résout pas |
| `UMAMI_UPSTREAM` | exécution | URL d'Umami, relayée sous `/stats/` |

Les variables `VITE_*`, `PUBLIC_*` et `SITE_URL` sont figées dans le JavaScript au build. Une modification impose un nouveau build, pas un simple redémarrage.

## Seeds et scripts de base

Tous se lancent depuis `server/`.

| Commande | Usage |
| --- | --- |
| `npm run db:seed` | Données de démo complètes (personnel, chambres, clients, réservations…). Bloqué si `APP_ENV=production` |
| `npm run db:seed:init` | Base neuve de production : rôles, permissions, plan comptable, catégories, premier compte ADMIN (`INIT_ADMIN_*`) |
| `npm run db:seed:inventory` | Catégories d'inventaire |
| `npm run db:seed:inventory-demo` | Articles d'inventaire de démonstration |
| `npm run db:seed:tasks-demo` | Tâches de démonstration, échéances autour d'aujourd'hui. Rejouer les remet à neuf ; `-- --clean` les supprime. Refuse une base distante hors préprod |
| `npm run db:backfill:stay-invoices` | Rattrapage : crée la facture de séjour des réservations qui n'en ont pas |
| `npm run db:studio` | Prisma Studio, http://localhost:5555 |

Les seeds de référence (`seedRoles.ts`, `seedPermissions.ts`, `seedChartOfAccounts.ts`, `seedExpenseCategories.ts`) sont idempotents. **Ils ne sont jamais rejoués en production** : toute donnée de référence nouvelle (permission, compte comptable) doit aussi arriver par une migration SQL. Voir [DONNEES.md](DONNEES.md#migrations).

Dans un conteneur déployé, les scripts `prisma/*.ts` se lancent avec `npx tsx prisma/<script>.ts` : l'image garde `src/`, `prisma/` et `tsx` pour cette raison.
