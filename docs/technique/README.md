# Documentation technique — Natura Lodge

Référence technique du dépôt : architecture, installation, API, données, règles métier, déploiement et qualité. Elle s'adresse aux développeurs qui reprennent ou maintiennent le projet, et à la personne qui l'exploite sur le VPS.

État décrit : serveur et client en version 2.5.2, site public en version 1.1.2, décembre 2026.

## Sommaire

| Document | Contenu |
| --- | --- |
| [INSTALLATION.md](INSTALLATION.md) | Prérequis, démarrage local, Docker, variables d'environnement, seeds |
| [BACKEND.md](BACKEND.md) | Architecture du serveur Express : couches, authentification, permissions, erreurs, concurrence, tâches planifiées, journalisation |
| [API.md](API.md) | Référence des routes HTTP et des permissions qu'elles exigent |
| [DONNEES.md](DONNEES.md) | Modèle Prisma, énumérations, vues KPI, migrations, plan comptable |
| [ECRITURES_COMPTABLES.md](ECRITURES_COMPTABLES.md) | Écriture passée au grand livre pour chaque opération : comptes débités et crédités |
| [METIER.md](METIER.md) | Règles métier implémentées : réservations, facturation, comptabilité, inventaire, caisses, demandes du site |
| [FRONTEND.md](FRONTEND.md) | Application de gestion (React) et site public (Astro) |
| [DEPLOIEMENT.md](DEPLOIEMENT.md) | Environnements, Coolify (production et préprod), monitoring, opérations courantes |
| [QUALITE.md](QUALITE.md) | Tests, intégration continue, conventions de code, procédure de contribution |

Documents existants, hors de ce dossier :

- [CAHIER_DE_CONCEPTION.md](../../CAHIER_DE_CONCEPTION.md) : besoins, acteurs, parcours public et décisions ouvertes.
- [docs/conception/INVENTAIRE.md](../conception/INVENTAIRE.md) et [docs/conception/CAISSES.md](../conception/CAISSES.md) : conception détaillée de l'inventaire et des clôtures de caisse.
- [ENVIRONNEMENTS.md](../../ENVIRONNEMENTS.md) : environnements et variables par environnement.
- [MANUEL_UTILISATION.md](../../MANUEL_UTILISATION.md) : guide pour le personnel.
- [monitoring/README.md](../../monitoring/README.md) : stack de supervision.
- [CHANGELOG.md](../../CHANGELOG.md) : historique des versions.
- [CLAUDE.md](../../CLAUDE.md) : résumé des règles à respecter lors d'une modification du code.

## Vue d'ensemble

Natura Lodge est un système de gestion hôtelière pour un établissement de Manambato, à Madagascar. Il comprend trois applications dans un seul dépôt :

| Package | Rôle | Technologie | Port local |
| --- | --- | --- | --- |
| `server/` | API REST, logique métier, comptabilité, tâches planifiées | Node 22, Express 4, TypeScript, Prisma 7, PostgreSQL 16 | 4000 |
| `client/` | Application de gestion pour le personnel, installable (PWA) | React 19, Vite 6, TailwindCSS 4, TanStack Query 5 | 3000 |
| `website/` | Site vitrine public, demande de réservation, espace client | Astro 7 (site statique), TailwindCSS 4 | 4321 |

```
             Personnel                          Voyageurs
                │                                   │
                ▼                                   ▼
   ┌─────────────────────────┐        ┌─────────────────────────┐
   │ client (nginx)          │        │ website (nginx)         │
   │ SPA React + PWA         │        │ pages Astro statiques   │
   │ /api/* → server:4000    │        │ /api/public/* → server  │
   └────────────┬────────────┘        └────────────┬────────────┘
                │ JWT Bearer                        │ cookie de session (SameSite=Lax)
                ▼                                   ▼
          ┌──────────────────────────────────────────────┐
          │ server (Express)                             │
          │ /api/*        : gestion (JWT + permissions)  │
          │ /api/public/* : site public (cookie client)  │
          │ /metrics, /health : supervision interne      │
          │ planificateur : expirations, emails, push    │
          └──────────────────────┬───────────────────────┘
                                 ▼
                       ┌───────────────────┐
                       │ PostgreSQL 16     │
                       └───────────────────┘
```

Principes structurants :

- **Une seule base de données.** Gestion, comptabilité et site public partagent la même base Postgres. Le site public ne lit et n'écrit que par l'API `/api/public`.
- **Aucune origine croisée pour le navigateur.** Chaque frontal est servi par son propre nginx, qui relaie les appels API vers le conteneur `server`. L'API n'a pas de domaine public.
- **Comptabilité en partie double intégrée.** Chaque facture visée, paiement, dépense, virement ou écart de caisse produit une écriture au grand livre. Les rapports (bilan, compte de résultat, KPI) sont calculés depuis ce grand livre.
- **Permissions configurables.** Les droits ne sont pas codés en dur par rôle : une matrice en base, modifiable par un ADMIN, décide de chaque action.
- **Concurrence traitée en base.** Les opérations sensibles (attribution de chambre, numérotation, paiement, visa, stock, caisse) verrouillent les lignes ou prennent un verrou consultatif PostgreSQL dans une transaction.

## Structure du dépôt

```
NaturaLodge/
├── server/                     API Express
│   ├── src/
│   │   ├── app.ts              application Express (sans listen), importée par les tests
│   │   ├── server.ts           démarrage : listen + planificateur
│   │   ├── routes/             un routeur par domaine
│   │   ├── services/           logique métier et accès Prisma
│   │   ├── validation/         schémas Zod
│   │   ├── middleware/         auth, permissions, erreurs, audit, métriques
│   │   ├── errors/             AppError et sous-classes
│   │   └── lib/                prisma, env, logger, verrous, numérotation, planificateur…
│   ├── prisma/                 schema.prisma, migrations, seeds, scripts de rattrapage
│   ├── scripts/                SQL d'audit et import des rapports de gérance
│   └── tests/                  tests d'intégration Vitest + Supertest
├── client/                     application de gestion React
│   └── src/{api,hooks,pages,components,context,lib,locales}
├── website/                    site public Astro
│   └── src/{pages,components,i18n,data,scripts,styles}
├── monitoring/                 Prometheus, Grafana, Loki, Promtail
├── docs/                       conception et documentation technique
├── docker-compose.yml          stack locale complète
├── docker-compose.preprod.yml  préprod en une ressource Coolify
├── docker-compose.monitoring.yml
├── Makefile                    commandes courantes (make help)
└── .github/workflows/          CI client et serveur
```
