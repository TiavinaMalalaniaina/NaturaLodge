# Déploiement et exploitation

Hébergement : un VPS (Contabo) géré par Coolify, qui fournit le reverse proxy Traefik et les certificats TLS Let's Encrypt. Le tableau complet des différences entre environnements est dans [ENVIRONNEMENTS.md](../../ENVIRONNEMENTS.md).

## Environnements

| | Développement | Préprod | Production |
| --- | --- | --- | --- |
| Branche | `feature/*`, `bugfix/*`, `develop` | `preprod` | `main` |
| Déploiement | Local | Automatique à chaque push | Automatique à chaque push |
| `APP_ENV` | `development` | `preprod` | `production` |
| `NODE_ENV` | `development` | `production` | `production` |
| Base | Postgres local | Base dédiée, jamais celle de prod | Base de prod |
| Données | Seed de démo | Seed de démo ou copie anonymisée | Réelles. `db:seed:init` seulement, seed de démo bloqué |
| Emails | Désactivés sans `SMTP_HOST` | Redirigés vers `MAIL_REDIRECT_TO` s'il est défini | Envoyés |

`APP_ENV` et `NODE_ENV` sont distincts : la préprod tourne en `NODE_ENV=production` pour se comporter comme la production, et seul `APP_ENV` la distingue. Tout comportement propre à un environnement teste `APP_ENV` (`appEnv`, `isPreprod`, `isProduction` côté serveur ; `APP_ENV` de `client/src/lib/appEnv.ts` côté client).

### Cycle de livraison

```
feature/* ──PR──▶ develop ──merge──▶ preprod ──recette OK──▶ main
 (dev local)       (CI)            (tests sur la préprod)    (prod)
```

Un correctif urgent part de `main`, puis est reporté sur `preprod` et `develop`.

## Production sur Coolify

Quatre ressources Coolify séparées dans le même projet, toutes sur la branche `main` :

| Ressource | Type | Répertoire de base | Nom de conteneur | Domaine |
| --- | --- | --- | --- | --- |
| `db` | PostgreSQL 16 | — | à fixer (voir plus bas) | aucun |
| `server` | Dockerfile | `/server` | `naturalodge-server-container` | aucun |
| `client` | Dockerfile | `/client` | `naturalodge-client-container` | admin, port 80 |
| `website` | Dockerfile | `/website` | — | site, port 80 |

Variables à saisir :

- **server** : celles de [server/.env.production.example](../../server/.env.production.example). `DATABASE_URL` pointe vers le conteneur `db`. `FRONTEND_URL` et `WEBSITE_URL` doivent être exactement les domaines de l'admin et du site, en `https://`.
- **client** : variables de build `VITE_APP_ENV=production` (défaut) et `VITE_API_URL=/api` (défaut). Variable d'exécution `API_UPSTREAM=naturalodge-server-container`.
- **website** : variables de build `SITE_URL=https://…`, `PUBLIC_API_URL=/api/public` (défaut), `PUBLIC_UMAMI_WEBSITE_ID` (facultatif). Variables d'exécution `API_UPSTREAM=naturalodge-server-container` et `UMAMI_UPSTREAM` (facultatif).

Les ressources communiquent par le réseau Docker `coolify`, partagé par toutes les ressources Coolify. Ni l'API ni la base n'ont de domaine : seuls l'admin et le site sont routés par Traefik.

Le conteneur `db` reçoit un nom aléatoire à chaque redéploiement, tant qu'aucun nom fixe n'est renseigné. Fixez-le dans Coolify (onglet *General* ou *Advanced*, *Container Name*), sinon `DATABASE_URL` et le monitoring perdent la base après un redéploiement.

### Première mise en service

1. Créer `db`, puis `server`, avec ses variables. Au démarrage, `server` applique les migrations (`prisma migrate deploy`).
2. Dans le terminal Coolify du conteneur `server` : `npx tsx prisma/seed.init.ts`. Ce seed crée les rôles, les permissions, le plan comptable, les catégories et le premier ADMIN (`INIT_ADMIN_*`).
3. Créer `client` et `website`, attribuer les domaines, déployer.
4. Vérifier : la page de connexion de l'admin s'affiche, la connexion fonctionne, et `wget -qO- http://localhost:4000/health`, lancé dans le terminal du conteneur `server`, renvoie `env: "production"`. `/health` n'est pas sous `/api` : nginx ne le relaie pas, il n'est joignable que depuis le réseau Docker.

### Mise à jour

Un push sur `main` redéploie. Les migrations s'appliquent au démarrage du conteneur `server`. Si une migration échoue, le serveur ne démarre pas : consulter ses logs dans Coolify. Une variable de build modifiée exige un rebuild de la ressource, pas un redémarrage.

## Préprod sur Coolify

Deux options.

### Option A — une ressource Docker Compose

Toute la préprod (`db`, `server`, `client`, `website`) dans une seule ressource, décrite par [docker-compose.preprod.yml](../../docker-compose.preprod.yml).

1. *New Resource → Docker Compose* depuis le dépôt, branche `preprod`, fichier `/docker-compose.preprod.yml`.
2. *Environment Variables* : celles de [.env.preprod.example](../../.env.preprod.example). Celles écrites `${VAR:?}` dans le compose sont obligatoires.
3. Domaines, port 80, sur `client` et `website` uniquement. Ils doivent valoir `PREPROD_FRONTEND_URL` et `PREPROD_WEBSITE_URL`.
4. Laisser « Connect To Predefined Network » désactivé.
5. Déployer. Pour des données de démo, lancer `npx tsx prisma/seed.ts` dans le terminal du service `server`.

Isolation forte : réseau et volumes propres, base et API jamais exposées, limites CPU et mémoire par service pour ne jamais affamer la production.

### Option B — ressources séparées, comme la production

Quatre ressources dans un environnement Coolify `preprod`, toutes sur la branche `preprod`. Utilisez des noms de conteneur **distincts de ceux de la production**.

| Ressource | Réglages |
| --- | --- |
| `db` | PostgreSQL 16. Nom de conteneur par exemple `naturalodge-preprod-db`. Identifiants différents de la production. Aucun domaine |
| `server` | Dockerfile, `/server`. Nom `naturalodge-preprod-server`. Variables de [server/.env.preprod.example](../../server/.env.preprod.example) : `APP_ENV=preprod`, `NODE_ENV=production`, `DATABASE_URL=postgresql://USER:PASS@naturalodge-preprod-db:5432/naturalodge?schema=public`, `JWT_SECRET` propre à la préprod, `FRONTEND_URL` et `WEBSITE_URL` de préprod, SMTP, `MAIL_REDIRECT_TO`, paire VAPID propre. Aucun domaine |
| `client` | Dockerfile, `/client`. Build : `VITE_APP_ENV=preprod`, `VITE_API_URL=/api`. Exécution : `API_UPSTREAM=naturalodge-preprod-server`. Domaine admin de préprod, port 80 |
| `website` | Dockerfile, `/website`. Build : `PUBLIC_APP_ENV=preprod`, `PUBLIC_API_URL=/api/public`, `SITE_URL=https://<domaine du site de préprod>`. Exécution : `API_UPSTREAM=naturalodge-preprod-server`, `UMAMI_UPSTREAM` vide. Domaine du site de préprod, port 80 |

Ordre : `db`, puis `server` (les migrations s'appliquent), puis `client` et `website`. Ensuite, `npx tsx prisma/seed.ts` si vous voulez des données de démo.

L'isolation est plus faible qu'avec l'option A. Les ressources partagent le réseau `coolify` avec la production, donc la préprod peut techniquement joindre les conteneurs de prod. Ce qui la protège :

- des noms de conteneurs distincts : un `API_UPSTREAM` ou un `DATABASE_URL` mal recopié brancherait la préprod sur la production ;
- des identifiants de base différents.

### Dans les deux cas

- Protéger les deux domaines de préprod (authentification HTTP Traefik ou liste d'IP) : la préprod contient des comptes de démo.
- Le site de préprod n'est jamais indexé (`noindex`).
- Connexion Google facultative, avec une URI de redirection `WEBSITE_URL` de préprod + `/api/public/auth/google/callback`.

## Monitoring

Stack séparée, `docker-compose.monitoring.yml`, lancée par SSH sur le VPS (`make monitoring-up`). Elle s'arrête et se met à jour sans toucher à l'application. Détail : [monitoring/README.md](../../monitoring/README.md).

| Couche | Outil |
| --- | --- |
| VPS | node-exporter |
| Conteneurs | cAdvisor |
| Base | postgres-exporter |
| nginx | nginx-prometheus-exporter (`/nginx_status`) |
| Application | `/metrics` du serveur |
| Logs | Promtail → Loki, consultables dans Grafana |
| Tableaux de bord | Grafana, dashboard « NaturaLodge — App Performance » provisionné |
| Disponibilité | Uptime Kuma (`/health` du serveur par le réseau Docker, et site public) |

- Grafana (port 3000) et Uptime Kuma (port 3001) sont liés à `127.0.0.1`. Accès par tunnel SSH : `ssh -L 3000:localhost:3000 -L 3001:localhost:3001 <user>@<vps>`.
- Rétention de 15 jours pour Prometheus et Loki. Ce sont des données de diagnostic : la traçabilité métier est dans `AuditLog`, en base.
- Un moniteur hébergé sur le VPS ne peut pas signaler la panne du VPS lui-même. Ajoutez un contrôle externe (par exemple UptimeRobot) sur l'URL publique.

## Opérations courantes

| Besoin | Commande ou action |
| --- | --- |
| Vérifier l'environnement | Terminal du conteneur `server` : `wget -qO- http://localhost:4000/health` |
| Logs du serveur | Coolify, onglet *Logs* de `server`, ou Grafana / Loki |
| Lancer un script de maintenance | Terminal Coolify de `server` : `npx tsx prisma/<script>.ts` |
| Consulter la base | Terminal Coolify de `db` : `psql -U <user> -d <db>` |
| Ajouter une permission ou un compte comptable | Migration SQL idempotente, puis déploiement. Pas de seed en production |
| Changer la matrice des droits | Écran `/permissions` (ADMIN). Effet immédiat, sans redéploiement |
| Changer le taux de TVA par défaut | Écran Réglages (ADMIN) |

### Sauvegardes

Aucune procédure de sauvegarde n'est encore décrite dans le dépôt (lot « mise en production » du cahier de conception). À mettre en place au minimum :

- une sauvegarde automatique quotidienne de la base de production, conservée hors du VPS. Coolify propose des sauvegardes planifiées des ressources PostgreSQL, vers un stockage S3 ;
- une sauvegarde manuelle avant toute migration sensible ou tout script qui écrit :

  ```bash
  docker exec <conteneur-db> pg_dump -U <user> -Fc <db> > naturalodge-$(date +%F).dump
  ```

- une restauration testée régulièrement sur une base jetable, par exemple la préprod avec des données anonymisées :

  ```bash
  pg_restore --clean --no-owner -U <user> -d <db_cible> naturalodge-AAAA-MM-JJ.dump
  ```

Ne jamais restaurer une sauvegarde de production dans la préprod sans l'anonymiser : la préprod envoie de vrais emails si `MAIL_REDIRECT_TO` est vide.
