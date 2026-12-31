# Feuille de route — Gestion des tâches

**Statut :** décisions du § 7 validées le 29 décembre 2026. Lot 1 détaillé dans
[TACHES_LOT1.md](TACHES_LOT1.md).
**Date :** 29 décembre 2026 · **Base :** version 2.5.2
**Choix de départ :** des tâches générales, créées à la main ou récurrentes. Le ménage des
chambres et la maintenance sont écartés pour l'instant (§ 1). Le premier lot se suffit à lui-même ;
les suivants s'ajoutent sans refonte.

---

## 1. Objectif

Savoir **ce qui est à faire, par qui, pour quand, et ce qui est fait**, sans passer par des
messages ou de mémoire :

- la gérante et le maintenancier voient sur leur téléphone la liste de leur journée ; les autres
  employés n'ont pas de téléphone pour l'instant, la gérante suit leurs tâches ;
- une demande faite à un collègue ne se perd pas, et on sait depuis quand elle attend ;
- les responsables voient les retards sans avoir à demander.

### Hors périmètre

- **Pour l'instant : maintenance** (signalement de panne, photos, chambre hors service). Elle pourra
  s'ajouter ensuite sur la même base. Le ménage des chambres a été ajouté avec le lot 3
  ([TACHES_LOT3.md](TACHES_LOT3.md)).
- Planning du personnel : horaires, congés, pointage.
- Évaluation individuelle ou classement des employés.
- Demandes saisies directement par les clients (site ou QR code en chambre).

---

## 2. Vue d'ensemble

| Lot | Résultat pour l'hôtel | Dépend de | Taille |
|---|---|---|---|
| **1 — Tâches** | Créer, attribuer et terminer une tâche ; liste « Mes tâches » sur téléphone | — | Grande |
| **2 — Notifications** | La personne concernée est prévenue sur son téléphone | 1 | Moyenne |
| **3 — Tâches récurrentes** | Les routines (groupe électrogène, jardin…) se créent toutes seules | 1 | Moyenne |
| **4 — Suivi** | Retards et délais pour les responsables | 1, plus quelques semaines d'usage | Petite |

Ordre conseillé : 1 → 2 → 3 → 4. Les tailles sont relatives, pas des durées. Chaque lot
passe en préprod et est essayé par la gérante et le maintenancier avant que le suivant commence.

---

## 3. Ce qui existe déjà, et ce qui manque

| Élément | État actuel | Conséquence |
|---|---|---|
| Rôles et permissions | Matrice configurable (`lib/permissions.ts`) | À réutiliser |
| Application sur téléphone | PWA installable | « Mes tâches » est pensé d'abord pour mobile |
| Notifications push | `staffPush.service.ts`, mais lié aux événements du site et envoyé à tous ceux qui ont `websiteRequests.view` | Lot 2 : rendre l'envoi générique et ciblable par personne |
| Planificateur | `lib/scheduler.ts`, passage chaque minute | Support des tâches récurrentes (lot 3) |
| Annuaire du personnel | `staff.view` réservé à ADMIN et MANAGER | L'accueil aura besoin d'une route limitée (id, nom, rôle) pour attribuer une tâche |

---

## 4. Lots

### Lot 1 — Tâches

**Contenu**
- Tâche : titre, description, priorité (normale, urgente), échéance, chambre facultative.
- Attribution à **une personne**, à **un rôle** (« tout le ménage »), ou à personne. Une tâche de
  rôle se prend avec « Je m'en occupe ».
- **Employés sans téléphone** : la tâche est attribuée à leur rôle ; la gérante la transmet de vive
  voix et la termine à leur place. L'historique indique qui a fait la saisie. Elle peut en terminer plusieurs
  d'un coup depuis la liste.
- Statuts : à faire → en cours → terminée, ou annulée avec motif. « En retard » est calculé à
  partir de l'échéance, jamais enregistré.
- Historique : création, attribution, changements de statut, commentaires.
- Écrans : **Mes tâches** (par défaut pour ceux qui n'ont pas `tasks.view_all`), **Toutes les tâches** (responsables et
  accueil, avec filtres) et fiche d'une tâche, en français, anglais et malgache.

**Terminé quand**
- le maintenancier ouvre l'application, voit ses tâches du jour et en termine une en deux touches ;
- la gérante termine en deux touches la tâche d'un employé sans téléphone ;
- deux personnes qui prennent la même tâche en même temps : une seule l'obtient ;
- un employé sans `tasks.view_all` ne voit que ses tâches et celles de son rôle, y compris en appelant l'API.

### Lot 2 — Notifications

**Contenu**
- Envoi push générique : vers une personne ou un rôle, sans changer les notifications du site.
- En pratique, seuls la gérante et le maintenancier en reçoivent pour l'instant.
- Notifications : tâche attribuée, tâche urgente pour mon rôle, tâche en retard (une seule fois, à
  la personne et au créateur).
- Rien de 20 h à 6 h, sauf tâche urgente (D3). Pas de notification pour ses propres actions.
- Compteur des tâches ouvertes dans le menu, pour ceux qui n'activent pas les notifications.

**Terminé quand** une tâche attribuée arrive sur le téléphone application fermée, une seule fois,
et n'arrive à personne d'autre.

### Lot 3 — Tâches récurrentes

**Contenu**
- Modèles : quotidien, certains jours de la semaine, ou un jour du mois ; attribution et heure
  d'échéance.
- Le planificateur crée la tâche du jour, en heure d'Antananarivo (`lib/businessDay.ts`).
- Mettre un modèle en pause ou le modifier ne change pas les tâches déjà créées.
- Listes de contrôle : points à cocher, par exemple pour l'ouverture de l'accueil.

**Terminé quand** un redémarrage du serveur ou deux instances ne créent jamais de doublon
(contrainte unique modèle + date), et qu'un arrêt de plusieurs jours ne crée pas une pile de
tâches périmées.

### Lot 4 — Suivi

**Contenu**
- Carte sur le tableau de bord : tâches en retard et urgentes.
- Délai moyen entre la création et la fin d'une tâche, et part des tâches terminées à temps.

**Terminé quand** un responsable repère ce qui bloque sans ouvrir la liste des tâches.

---

## 5. Base technique

Deux tables pour le lot 1 (détail dans [TACHES_LOT1.md](TACHES_LOT1.md)) : `Task`, et `TaskEvent`,
le fil immuable de la tâche, commentaires compris.

Ajout suivant : `TaskTemplate` et points de contrôle (lot 3).

- Tout changement de statut passe par `task.service.ts`, qui verrouille la ligne `Task`
  (`FOR UPDATE`) et écrit l'événement dans la même transaction.
- Une tâche n'est jamais supprimée : elle est annulée.
- Aucun effet comptable.

### Permissions

| Clé | Ce qu'elle autorise | Rôles par défaut | Lot |
|---|---|---|---|
| `tasks.view` | Voir ses tâches et celles de son rôle, les prendre, les terminer, les commenter | Tous, dont le rôle du maintenancier | 1 |
| `tasks.view_all` | Voir toutes les tâches | ADMIN, MANAGER, GERANT | 1 |
| `tasks.manage` | Créer, attribuer, modifier, annuler, terminer à la place d'un employé | ADMIN, MANAGER, GERANT | 1 |
| `tasks.manage_templates` | Gérer les tâches récurrentes | ADMIN, MANAGER | 3 |

À déclarer dans `seedPermissions.ts` **et** dans une migration idempotente, sinon elles
n'arrivent pas en production. La migration donne `tasks.view` à **tous les rôles présents en base**,
et pas à une liste de noms : le rôle du maintenancier, créé hors du seed, la reçoit ainsi.

---

## 6. Risques

| Risque | Parade |
|---|---|
| Le personnel n'utilise pas l'application | Faire essayer le lot 1 à la gérante et au maintenancier avant le lot 2 ; terminer une tâche en deux touches |
| La gérante devient le seul point de saisie pour les employés sans téléphone | Terminer plusieurs tâches d'un coup depuis la liste ; ne créer que les tâches utiles à suivre |
| Trop de notifications, donc désactivées | Trois cas seulement au lot 2, silence la nuit |
| Réseau faible dans certaines zones de l'hôtel | L'application n'enregistre rien hors ligne : message clair et nouvel essai. Mode hors ligne à étudier seulement si le problème est constaté |

---

## 7. Décisions validées (29 décembre 2026)

| # | Question | Décision |
|---|---|---|
| **D1** | Qui a un téléphone ? | **Seuls la gérante et le maintenancier, pour l'instant.** Attribution à la personne pour eux, au rôle pour les autres, avec saisie par la gérante. Si d'autres employés s'équipent, rien n'est à changer dans l'application. |
| **D2** | Le personnel d'entretien peut-il créer des tâches ? | **Non pour le moment.** Il peut commenter les siennes. Modifiable dans l'écran Permissions. |
| **D3** | Heures sans notification ? | **De 20 h à 6 h**, sauf tâche urgente. |

---

## 8. Prochaines étapes

1. Rôle du maintenancier : créé en base (29 décembre 2026). Vérifier qu'il existe aussi en préprod
   et en production, et que son compte y est rattaché.
2. Lot 1 développé sur `feature/taches` ([TACHES_LOT1.md](TACHES_LOT1.md)).
3. Lancer les tests d'intégration et fusionner dans `develop`.
4. Le faire essayer en préprod par la gérante et le maintenancier, puis ajuster avant le lot 2.
