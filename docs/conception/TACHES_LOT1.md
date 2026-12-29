# Conception détaillée — Tâches, lot 1

**Statut :** validée le 29 décembre 2026 (choix du § 9 compris), implémentée sur `feature/taches`.
**Date :** 29 décembre 2026 · **Base :** version 2.5.2
**Feuille de route :** [TACHES.md](TACHES.md)

Le lot 1 permet de créer, attribuer, suivre et terminer une tâche. Il ne comprend ni
notifications (lot 2), ni récurrence (lot 3), ni statistiques (lot 4).

---

## 1. Qui fait quoi

| Personne | Ce qu'elle fait |
|---|---|
| **Gérante** (GERANT), ADMIN, MANAGER | Crée, attribue, modifie et annule ; voit tout ; termine à la place d'un employé sans téléphone |
| **Maintenancier** (rôle créé en base) | Voit ses tâches et celles de son rôle, les commence, les commente, les termine |
| **Autres employés** | Pas de téléphone : leurs tâches sont attribuées à leur rôle, la gérante les transmet et les termine |

---

## 2. Cycle de vie

```mermaid
stateDiagram-v2
  [*] --> TODO : créer
  TODO --> IN_PROGRESS : commencer / « Je m'en occupe »
  IN_PROGRESS --> TODO : rendre à l'équipe / réattribuer
  TODO --> DONE : terminer
  IN_PROGRESS --> DONE : terminer
  TODO --> CANCELLED : annuler (motif)
  IN_PROGRESS --> CANCELLED : annuler (motif)
  DONE --> TODO : rouvrir
```

| Action | Qui | Effet |
|---|---|---|
| **Commencer** | La personne attribuée | `IN_PROGRESS` |
| **Je m'en occupe** | Un membre du rôle, si personne n'a pris la tâche | Devient la personne attribuée, `IN_PROGRESS` ; le rôle reste enregistré |
| **Rendre à l'équipe** | La personne qui l'a prise | Plus de personne attribuée, `TODO`. Seulement si la tâche a un rôle |
| **Terminer** | La personne attribuée ; un membre du rôle si personne ne l'a prise ; `tasks.manage` | `DONE`, avec l'auteur de la saisie. Une tâche libre terminée par un membre du rôle lui est attribuée |
| **Rouvrir** | `tasks.manage` ; ou l'auteur de la saisie, le jour même (appui par erreur) | `TODO` |
| **Annuler** | `tasks.manage` | `CANCELLED`, motif obligatoire, définitif |
| **Modifier, réattribuer** | `tasks.manage`, tâche ouverte seulement | Une réattribution remet à `TODO` |
| **Commenter** | Toute personne qui voit la tâche, même fermée | — |

Une action impossible dans l'état actuel (tâche déjà prise, déjà terminée) renvoie **409** avec
une phrase claire ; l'écran se recharge.

---

## 3. Modèle de données

Deux tables, au lieu des trois prévues dans la feuille de route : un commentaire est un événement
comme un autre, et la fiche affiche un seul fil chronologique.

```prisma
enum TaskStatus   { TODO  IN_PROGRESS  DONE  CANCELLED }
enum TaskPriority { NORMAL  URGENT }   // dans cet ordre : le tri décroissant met URGENT en premier

enum TaskEventType {
  CREATED  UPDATED  ASSIGNED  STARTED  CLAIMED  RELEASED  COMPLETED  REOPENED  CANCELLED  COMMENT
}

model Task {
  id             String       @id @default(cuid())
  title          String
  description    String       @default("")
  priority       TaskPriority @default(NORMAL)
  status         TaskStatus   @default(TODO)
  // Journée de l'hôtel (heure d'Antananarivo, lib/businessDay.ts), et heure facultative « HH:mm ».
  dueDate        DateTime?    @db.Date
  dueTime        String?
  assignee       User?        @relation("TaskAssignee", fields: [assigneeId], references: [id], onDelete: SetNull)
  assigneeId     String?
  // Conservé quand un membre du rôle prend la tâche, pour pouvoir la rendre à l'équipe.
  assignedRole   Role?        @relation(fields: [assignedRoleId], references: [id], onDelete: SetNull)
  assignedRoleId String?
  room           Room?        @relation(fields: [roomId], references: [id], onDelete: SetNull)
  roomId         String?
  createdBy      User?        @relation("TaskCreatedBy", fields: [createdById], references: [id], onDelete: SetNull)
  createdById    String?
  // Auteur de la saisie : la gérante quand elle termine à la place d'un employé.
  completedBy    User?        @relation("TaskCompletedBy", fields: [completedById], references: [id], onDelete: SetNull)
  completedById  String?
  startedAt      DateTime?
  completedAt    DateTime?
  cancelledAt    DateTime?
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt
  events         TaskEvent[]

  @@index([assigneeId, status])
  @@index([assignedRoleId, status])
  @@index([status, dueDate])
}

// Fil de la tâche : jamais modifié ni supprimé.
model TaskEvent {
  id        String        @id @default(cuid())
  task      Task          @relation(fields: [taskId], references: [id], onDelete: Cascade)
  taskId    String
  type      TaskEventType
  author    User?         @relation(fields: [authorId], references: [id], onDelete: SetNull)
  authorId  String?
  comment   String        @default("")   // texte du commentaire, ou motif d'annulation
  details   Json?                        // champs modifiés, ancienne et nouvelle attribution (noms)
  createdAt DateTime      @default(now())

  @@index([taskId, createdAt])
}
```

### Règles

- **Attribution** : à la création, une personne **ou** un rôle **ou** personne, jamais les deux.
  Les deux ne coexistent qu'après « Je m'en occupe ».
- **En retard** : calculé par le serveur (`isOverdue`), jamais enregistré. Tâche ouverte dont la
  date est passée, ou dont la date est aujourd'hui et l'heure passée. Sans heure, une tâche n'est en
  retard que le lendemain.
- `dueTime` exige `dueDate`. Une date passée est refusée à la création, et à la modification si elle
  change.
- **Employé supprimé** : ses tâches ouvertes n'ont plus de personne attribuée et apparaissent dans le filtre
  « Non attribuées » (ou reviennent à leur rôle). **Employé inactif** : l'attribution reste, signalée
  dans la liste ; on ne peut plus lui en donner de nouvelles.

---

## 4. Visibilité

| Permission | Tâches visibles |
|---|---|
| `tasks.view` | Celles attribuées à moi ou à mon rôle, et celles que j'ai créées |
| `tasks.view_all` | Toutes |

- Le filtre est appliqué par le serveur dans **chaque** lecture et action. Une tâche hors de portée
  renvoie **404**, pour ne pas révéler son existence.
- Le jeton de connexion porte le **nom** du rôle au moment de la connexion. Le service lit donc le
  `roleId` actuel de l'utilisateur en base : un changement ou un renommage de rôle prend effet tout
  de suite pour les tâches.

### Permissions et migration

| Clé | Rôles par défaut |
|---|---|
| `tasks.view` | **Tous les rôles présents en base**, dont celui du maintenancier |
| `tasks.view_all` | ADMIN, MANAGER, GERANT |
| `tasks.manage` | ADMIN, MANAGER, GERANT |

Déclarées dans `seedPermissions.ts` et dans la migration. Pour `tasks.view`, la migration ne filtre
pas sur le nom du rôle :

```sql
INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id"), r."id", p."id"
FROM "Role" r CROSS JOIN "Permission" p
WHERE p."key" = 'tasks.view'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
```

Un rôle créé **après** la migration doit recevoir `tasks.view` dans l'écran Permissions.

---

## 5. API

Routes sous `/api/tasks`, avec `authenticate` + `can(...)`, schémas dans
`validation/task.schema.ts`.

| Méthode et route | Rôle | Permission |
|---|---|---|
| `GET /mine` | Mes tâches ouvertes (les miennes, et celles de mon rôle que personne n'a prises) et celles que j'ai terminées aujourd'hui. Sans pagination | `tasks.view` |
| `GET /` | Liste paginée. Filtres : `status` (`open` par défaut), `assigneeId`, `roleId`, `unassigned`, `due` (`overdue`, `today`), `priority`, `roomId`, `search` (titre) | `tasks.view_all` |
| `GET /assignees` | Personnes actives (id, nom, rôle) et rôles auxquels on peut attribuer | `tasks.manage` |
| `GET /:id` | Tâche, fil des événements et actions permises | `tasks.view` |
| `POST /` | Créer | `tasks.manage` |
| `POST /batch` | Créer plusieurs tâches : 1 à 50 `titles`, réglages communs, tout ou rien | `tasks.manage` |
| `PATCH /:id` | Modifier, réattribuer | `tasks.manage` |
| `POST /:id/start` · `/claim` · `/release` | Commencer, prendre, rendre | `tasks.view` |
| `POST /:id/complete` | Terminer, commentaire facultatif | `tasks.view` |
| `POST /assign` | Attribuer plusieurs tâches (`ids`, 50 au plus) à une personne, un rôle ou personne | `tasks.manage` |
| `POST /complete` | Terminer plusieurs tâches (`ids`, 50 au plus) | `tasks.manage` |
| `POST /:id/reopen` | Rouvrir | `tasks.view`, règle du § 2 |
| `POST /:id/cancel` | Annuler, motif obligatoire | `tasks.manage` |
| `POST /:id/comments` | Commenter | `tasks.view` |

- `/mine`, `/assignees` et `/complete` se déclarent **avant** `/:id`.
- **Actions permises** : chaque tâche est renvoyée avec `actions: ['start', 'complete', …]`. Les
  règles du § 2 vivent ainsi au même endroit, et l'écran n'affiche que ce qui marchera.
- **`GET /assignees`** existe parce que `staff.view` est réservé à ADMIN et MANAGER. Il ne renvoie ni
  email ni identifiant de connexion, et seulement les rôles qui ont `tasks.view` : sinon la tâche ne
  serait vue par personne.
- **Terminer plusieurs** : une tâche déjà fermée entre-temps est ignorée, pas bloquante. Réponse :
  `{ completed: [ids], skipped: [ids] }`.
- **Tri** : date d'échéance croissante (sans date à la fin), puis urgentes d'abord, puis les plus
  anciennes.
- Limites : titre 1 à 120 caractères, description 2 000, commentaire 1 000, motif 1 à 300.

### Service

`task.service.ts` est le seul point qui écrit `Task` et `TaskEvent`. Chaque action, dans une
transaction :

1. verrouille la ou les lignes `Task` (`SELECT … FOR UPDATE`, ids triés) ;
2. relit la tâche, vérifie la portée (404) puis l'état et le droit (409 ou 403) ;
3. écrit la tâche **et** son événement.

Deux « Je m'en occupe » simultanés se suivent donc : le second voit la tâche déjà prise et reçoit 409.

---

## 6. Écrans

Une entrée **Tâches** (`/tasks`) dans le groupe Général du menu, avec `tasks.view`.

### Mes tâches (écran du maintenancier)

```text
┌──────────────────────────────────┐
│ ☰            Tâches              │
├──────────────────────────────────┤
│  Mes tâches                      │
│  4 à faire · 1 en retard         │
│                                  │
│  EN RETARD                       │
│ ┌──────────────────────────────┐ │
│ │ ● URGENT                     │ │
│ │ Réparer la pompe du puits    │ │
│ │ Hier                         │ │
│ │ [ Commencer ]  [ Terminer ]  │ │
│ └──────────────────────────────┘ │
│                                  │
│  AUJOURD'HUI                     │
│ ┌──────────────────────────────┐ │
│ │ Changer l'ampoule            │ │
│ │ Chambre 3 · avant 14:00      │ │
│ │ En cours       [ Terminer ]  │ │
│ └──────────────────────────────┘ │
│ ┌──────────────────────────────┐ │
│ │ Préparer les kayaks          │ │
│ │ Pour l'équipe                │ │
│ │ [ Je m'en occupe ]           │ │
│ └──────────────────────────────┘ │
│                                  │
│  À VENIR (1)                  ⌄  │
│  TERMINÉES AUJOURD'HUI (2)    ⌄  │
└──────────────────────────────────┘
```

**Terminer** ouvre une feuille en bas de l'écran (`Modal.tsx`), donc deux touches en tout :

```text
┌──────────────────────────────────┐
│  Terminer « Changer l'ampoule » ?│
│  ┌────────────────────────────┐  │
│  │ Commentaire (facultatif)   │  │
│  └────────────────────────────┘  │
│  [          Terminer          ]  │
│  [           Retour           ]  │
└──────────────────────────────────┘
```

- Sections dans l'ordre : En retard, Aujourd'hui, Sans échéance, À venir, Terminées aujourd'hui
  (avec « Rouvrir »). Une section vide ne s'affiche pas.
- Toucher la carte ouvre la fiche. Boutons d'au moins 44 px de haut.
- Rechargement toutes les minutes et au retour sur l'application, puisqu'il n'y a pas encore de
  notifications.
- Sans réseau : message « Non enregistré, vérifiez la connexion », et la tâche garde son état. Aucun
  affichage anticipé du succès.
- Liste vide : « Aucune tâche pour vous aujourd'hui. »

### Toutes les tâches (écran de la gérante)

- Affiché par défaut avec `tasks.view_all` ; onglet **Mes tâches** à côté.
- Vue en cartes ou en tableau (`ViewToggle.tsx`) : titre, attribution, chambre, échéance, statut.
- Raccourcis : **En retard**, **Aujourd'hui**, **Non attribuées**, par personne ou par rôle.
- Cases à cocher, puis **Terminer la sélection** : c'est le geste du soir pour les employés sans
  téléphone.
- La sélection sert aussi à **Attribuer** : une ou plusieurs tâches, sans ouvrir leur fiche.
- Bouton **Nouvelle tâche**, qui ouvre une page dédiée (`/tasks/new`) : pas de défilement à l'intérieur
  d'une fenêtre.

```text
┌──────────────────────────────────┐
│  Nouvelle tâche                  │
│  Titre        [                ] │
│  Pour         [ Personne/rôle ⌄] │
│  Échéance     [Auj.][Demain][…]  │
│  Heure        [ facultatif     ] │
│  Urgente      ( )                │
│  › Chambre, description          │
│  [            Créer            ] │
└──────────────────────────────────┘
```

« Pour » utilise `SearchSelect.tsx`, avec deux groupes : Personnes et Équipes. Seul le titre est
obligatoire. Le mode **Plusieurs tâches** prend un titre par ligne (liste collée acceptée, puces
retirées) ; attribution, échéance, urgence, chambre et description sont communes.

### Fiche d'une tâche (`/tasks/:id`)

Titre, statut, attribution, échéance, chambre et description ; actions permises ; puis le fil :

```text
  Changer l'ampoule · Terminée
  ─────────────────────────────
  08:10  Créée par la gérante, pour le maintenancier
  09:30  Commencée par le maintenancier
  09:42  « Il ne reste que 2 ampoules en stock »
  09:45  Terminée par le maintenancier
```

Quand la gérante termine à la place d'un employé : « Terminée, saisie par … ».

### Fichiers client

`api/tasks.ts`, `hooks/useTasks.ts`, `pages/Tasks.tsx`, `pages/TaskDetail.tsx`, `pages/TaskForm.tsx`,
`components/tasks/` (listes, actions, attribution), textes dans `locales/{fr,en,mg}.json`.

---

## 7. Tests d'intégration

`server/tests/tasks/`, avec un rôle créé dans le test pour représenter le maintenancier.

**Portée**
- Un employé voit ses tâches et celles de son rôle ; les autres renvoient 404, en lecture comme pour
  chaque action.
- `GET /` sans `tasks.view_all` et `POST /` sans `tasks.manage` : 403.
- Un changement de rôle prend effet sans nouvelle connexion.
- `GET /assignees` : pas d'employé inactif, pas de rôle sans `tasks.view`, pas d'email.

**Cycle de vie**
- Deux « Je m'en occupe » simultanés : un seul 200, l'autre 409, une seule ligne `CLAIMED`.
- Un membre du rôle ne termine pas une tâche prise par un collègue.
- La gérante termine la tâche d'un rôle : `completedBy` est la gérante, l'attribution ne change pas.
- Terminer plusieurs : une tâche déjà fermée est dans `skipped`, les autres sont terminées.
- Rouvrir : permis à l'auteur le jour même, refusé le lendemain, permis à la gérante.
- Une tâche annulée ne change plus d'état ; annulation sans motif refusée (400).
- Chaque action crée exactement un événement ; une action refusée n'en crée aucun.

**Échéances**
- En retard sans heure (le lendemain) et avec heure (dès l'heure passée), vérifié autour de minuit à
  Antananarivo, où la date UTC est encore celle de la veille.

---

## 8. Ordre de réalisation

| Étape | Contenu | Vérification |
|---|---|---|
| 1 | Schéma, migration, permissions | Migration rejouée sur la base de test ; `tasks.view` donnée à un rôle hors seed |
| 2 | Service, routes et tests | Tests du § 7 au vert |
| 3 | Mes tâches et fiche | Essai en largeur de téléphone |
| 4 | Toutes les tâches, création, sélection multiple | Parcours complet gérante → maintenancier |
| 5 | Mise à jour de `CLAUDE.md`, `docs/technique/` et `MANUEL_UTILISATION.md` | — |
| 6 | Préprod | Essai par la gérante et le maintenancier sur leurs téléphones |

**Avant la préprod**, y créer le rôle et le compte du maintenancier.

---

## 9. Choix validés (29 décembre 2026)

| # | Question | Choix |
|---|---|---|
| **L1** | La gérante voit-elle aussi les tâches de l'ADMIN et du MANAGER ? | **Oui.** Pas de tâche privée au lot 1. |
| **L2** | Noter quel employé sans téléphone a fait le travail ? | **Pas de champ dédié** : la gérante peut l'écrire en commentaire. Sinon, attribuer la tâche à la personne plutôt qu'à son rôle, si elle a un compte. |
| **L3** | Une tâche terminée peut-elle être rouverte ? | **Oui** : par la gérante à tout moment, par l'auteur le jour même. |
