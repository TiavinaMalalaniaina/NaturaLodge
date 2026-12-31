# Frontaux

Deux frontaux, chacun servi par son propre nginx en production :

| | Application de gestion (`client/`) | Site public (`website/`) |
| --- | --- | --- |
| Public | Personnel de l'hôtel | Voyageurs |
| Type | SPA React, installable (PWA) | Pages statiques Astro + scripts TypeScript |
| API | `/api/*`, jeton JWT | `/api/public/*`, cookie de session |
| Langues | FR (défaut), EN, MG | FR (racine), EN (`/en/`) |

## Application de gestion (`client/`)

React 19, React Router 7, TypeScript 5.8, Vite 6, TailwindCSS 4, TanStack Query 5, Axios, react-hook-form + Zod, motion (animations), lucide-react (icônes), i18next.

### Organisation

```
client/src/
├── main.tsx        QueryClient (staleTime 30 s, 1 nouvel essai), BrowserRouter, bandeau d'environnement
├── App.tsx         routes, garde d'authentification et de permission
├── api/            un fichier par ressource : fonctions async sur l'instance axios
├── hooks/          un hook TanStack Query par ressource (useXxx, useCreateXxx, useUpdateXxx…)
├── pages/          un écran par route
├── components/     composants partagés, modals, sous-dossiers cash/, inventory/, invoice/, kpi/, tasks/
├── context/        AuthContext (utilisateur, permissions, can()), NotificationContext
├── lib/            statuts, formats, couleurs, environnement, push, utilitaires (cn)
├── locales/        en.json, fr.json, mg.json
└── types.ts        types partagés
```

### Flux de données

1. `api/client.ts` : instance axios. `baseURL` = `VITE_API_URL`. Un intercepteur ajoute `Authorization: Bearer <naturalodge_token>`. Sur 401, sauf pour `/auth/login`, il vide le jeton et redirige vers `/login`. L'exception est nécessaire : sans elle, un mauvais mot de passe rechargerait la page au lieu d'afficher l'erreur.
2. `api/*.ts` : appels HTTP. Les énumérations du serveur (MAJUSCULES) sont normalisées en minuscules.
3. `hooks/*.ts` : `useQuery` et `useMutation`. **Une mutation invalide toujours les requêtes concernées.**
4. Pages et composants : consomment les hooks. `QueryLoader.tsx` fournit `<PageLoader>` et `<PageError>`.

### Authentification et droits

- `AuthContext` charge `/auth/me` au démarrage si un jeton existe, et expose `user`, `login`, `logout` et `can(permissionKey)`.
- `ProtectedRoute` redirige vers `/login` sans session, et peut exiger une permission (`<ProtectedRoute permission="…">`).
- Masquer une action avec `can()` est une commodité d'interface : le serveur vérifie toujours la permission.

### Routes

| Route | Page | Permission exigée par la route |
| --- | --- | --- |
| `/login`, `/reset-password` | `Login`, `ResetPassword` | publique |
| `/dashboard` | `Dashboard` | session |
| `/daily` | `DailyOverview` | session ; chaque partie selon sa permission |
| `/website-requests` | `WebsiteRequests` | `websiteRequests.view` |
| `/reservations`, `/reservations/:id` | `Reservations`, `BookingDetail` | session |
| `/reservations/new` | `NewReservation` | `bookings.create` |
| `/rooms`, `/rooms/types`, `/rooms/:id` | `Rooms`, `RoomTypes`, `RoomDetail` | session |
| `/guests`, `/guests/:id` | `Guests`, `GuestProfile` | session |
| `/invoices`, `/invoices/:bookingId`, `/invoices/document/:invoiceId` | `Invoices`, `InvoiceView`, `InvoiceDocument` | session |
| `/payments` | `Payments` | session |
| `/settings` | `Settings` | session |
| `/staff`, `/staff/:id` | `Staff`, `StaffDetail` | `staff.view` |
| `/staff/new` | `NewStaff` | `staff.create` |
| `/account` | `Account` | — |
| `/expenses` | `Expenses` | `expenses.view` |
| `/inventory`, `/inventory/counts/:id` | `Inventory`, `InventoryCount` | `inventory.view`, `inventory.count` |
| `/tasks`, `/tasks/:id` | `Tasks`, `TaskDetail` | `tasks.view` |
| `/tasks/recurring`, `/tasks/recurring/new`, `/tasks/recurring/:id` | `TaskTemplates`, `TaskTemplateForm.tsx` | `tasks.manage_templates` |
| `/housekeeping` | `Housekeeping` | `rooms.view` |
| `/tasks/new`, `/tasks/:id/edit` | `NewTask`, `EditTask` (`TaskForm.tsx`) | `tasks.manage` |
| `/treasury` | `Treasury` | `ledger.view_cash_accounts` |
| `/treasury/closings`, `/treasury/closings/:id` | `CashClosings`, `CashClosing` | `cash.count` |
| `/reports`, `/kpi/*` | `Reports`, `KpiLayout` (occupation, facturation, rentabilité) | `ledger.view_reports` |
| `/accounts`, `/treasury-access` | `Accounts`, `TreasuryAccess` | `ledger.manage_accounts` |
| `/audit-log` | `AuditLog` | `auditLogs.view` |
| `/permissions` | `Permissions` | `permissions.manage` |

Les routes marquées « session » s'appuient sur les permissions de leurs appels API, et masquent leurs actions avec `can()`.

### Conventions d'interface

- **Pages plutôt que modals** pour créer ou consulter un document complet (nouvelle réservation, facture). Les modals sont réservées aux actions courtes (confirmation, formulaire rapide). `InvoiceView.tsx` a son propre CSS `@media print`, et la classe `.no-print` masque le shell `AppLayout` à l'impression.
- **Liste à choix avec recherche** : un seul champ, `components/SearchSelect.tsx` (combobox ARIA, options groupables). Jamais un champ de recherche séparé au-dessus d'un `<select>`.
- **Classes Tailwind** : combiner avec `cn()` (`lib/utils`).
- **Textes** : toujours `t('clé')`, jamais de texte en dur. La règle ESLint `i18next/no-literal-string` le vérifie en CI.
- **Grille de réservations** (`Reservations.tsx`, `useVirtualDayGrid`) : colonnes virtualisées horizontalement (colonnes visibles ± 50 jours), réservations pré-indexées par chambre (`bookingsByRoomId`). Ne pas revenir à un rendu de toutes les colonnes.

### Internationalisation

`src/i18n.ts` : i18next, français par défaut et en repli. La langue choisie est stockée dans `localStorage` et appliquée à `<html lang>`. Une clé ajoutée doit l'être dans les trois fichiers `locales/{fr,en,mg}.json`.

### PWA et notifications

- `vite-plugin-pwa` (Workbox `generateSW`) : manifeste et service worker générés au build. Seuls les assets statiques (JS, CSS, HTML, icônes) sont mis en cache. **Aucun cache sur `/api/*`** : les données restent en temps réel.
- Le manifeste et le titre portent « PREPROD » en préprod. Icônes dans `client/public/`, générées depuis `pwa-source.svg`.
- `public/push-sw.js`, importé par le service worker, affiche les notifications push. `lib/push.ts` et `PushToggle.tsx` gèrent l'abonnement. `logout` désabonne l'appareil.
- `WebsiteEventsWatcher.tsx` interroge `/api/website-requests/events` pour la cloche des nouvelles demandes.
- Le service worker n'est actif qu'en build de production, jamais avec `npm run dev`.

### Environnement

`lib/appEnv.ts` lit `VITE_APP_ENV`. `EnvBanner` affiche un bandeau hors production, et le titre de l'onglet est préfixé `[DEV]` ou `[PREPROD]`. Pour un comportement propre à un environnement, testez `APP_ENV`, jamais `NODE_ENV`.

### Build et service

`npm run build` produit `dist/`. L'image Docker (`client/Dockerfile`) sert `dist/` avec nginx 1.27. `nginx.conf.template`, substitué au démarrage du conteneur :

- relaie `/api/` vers `http://${API_UPSTREAM}:4000/api/` ;
- renvoie `index.html` pour les routes de la SPA (`try_files`) ;
- met en cache 7 jours (`immutable`) les fichiers statiques ;
- expose `/nginx_status` pour nginx-prometheus-exporter, limité aux réseaux privés Docker.

## Site public (`website/`)

Astro 7 en sortie statique, TailwindCSS 4. Aucun framework côté navigateur : les interactions sont des scripts TypeScript (`src/scripts/`).

### Organisation

```
website/src/
├── pages/            routes FR à la racine, EN sous en/. Chaque page instancie un composant avec la langue
├── components/       Home, ReservationPage, LoginPage, AccountPage, LegalPage, Alternates (hreflang), Analytics
├── layouts/          ClientLayout
├── scripts/          client.ts (appels API, réservation, connexion), account.ts (espace client), analytics.ts
├── i18n/             ui.ts (textes FR/EN), legal.ts (pages légales), server.ts (traduction des messages de l'API)
├── data/hotel.ts     coordonnées, catégories, capacités, tarifs affichés, politique d'annulation, mentions légales
└── styles/           global.css, client.css
```

| Page FR | Page EN | Rôle |
| --- | --- | --- |
| `/` | `/en/` | Accueil, chambres, contacts |
| `/reservation/` | `/en/reservation/` | Recherche de disponibilité et demande multichambre |
| `/connexion/` | `/en/connexion/` | Inscription, connexion, Google, mot de passe oublié |
| `/mes-reservations/` | `/en/mes-reservations/` | Suivi des demandes, dépôt de preuves, annulation |
| `/mentions-legales/`, `/confidentialite/`, `/conditions/` | idem sous `/en/` | Pages légales |
| `/robots.txt`, `/sitemap.xml` | — | Générés au build. En préprod, `robots.txt` interdit l'indexation |

### Points techniques

- **Appels API par la même origine** : `PUBLIC_API_URL=/api/public`, relayé par le nginx du site vers `API_UPSTREAM`. Le cookie de session reste un cookie de premier niveau (`SameSite=Lax`).
- **Content-Security-Policy stricte**, sans `unsafe-inline`. Astro est configuré pour ne jamais intégrer de styles en ligne (`inlineStylesheets: 'never'`, `assetsInlineLimit: 0`). Les en-têtes de sécurité partent de `website/security-headers.conf`. Le build en génère la version finale (`security-headers.generated.conf`), installée comme snippet nginx.
- **Messages de l'API** : l'API répond en français. Les pages anglaises traduisent les messages destinés aux clients via `src/i18n/server.ts`. Tout nouveau message serveur visible par le client doit y être ajouté.
- **`SITE_URL`** (build) devient le `site` d'Astro. Sans lui, pas d'aperçu de partage (`og:image`, `og:url`) ni de hreflang, qui exigent des URLs absolues.
- **Mesure d'audience** : Umami, production uniquement, sans cookie. Script et envoi passent par `/stats/`, relayé par nginx vers `UMAMI_UPSTREAM`. L'IP du visiteur est prise dans `X-Forwarded-For`.
- **Préprod** : en-tête `X-Robots-Tag: noindex` et `robots.txt` en `Disallow`.
- **Politique d'annulation** : définie à trois endroits, à modifier ensemble. `policy` dans `data/hotel.ts`, `src/i18n/ui.ts` et `client/src/lib/paymentInstructions.ts`.

Le contenu éditorial et la checklist avant publication sont dans [website/README.md](../../website/README.md).
