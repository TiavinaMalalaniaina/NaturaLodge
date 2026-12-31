# Conception — Ménage des chambres et tâches récurrentes

**Date :** 31 décembre 2026 · **Feuille de route :** [TACHES.md](TACHES.md) (lot 3, plus le ménage, reporté au départ)

Le lot 2 (notifications) n'est pas fait : il ne bloque pas celui-ci.

## 1. Ménage

**Une chambre est à nettoyer tant qu'elle a une tâche de ménage ouverte.** Aucun état de propreté n'est
enregistré sur la chambre : terminer la tâche et marquer la chambre propre sont le même geste.

| Événement | Effet |
|---|---|
| Check-out | Une tâche par chambre, pour aujourd'hui, à l'équipe réglée dans Paramètres |
| Un client arrive le jour même dans la chambre | Tâche urgente |
| Client installé déplacé, ou chambre retirée de son séjour | Ménage de la chambre quittée |
| Départ annulé | Tâche annulée si elle est encore ouverte |
| « Marquer propre » ou tâche terminée | Chambre propre |
| Tâche annulée | Chambre considérée propre, motif dans l'historique |

- Au plus une tâche de ménage ouverte par chambre (verrou sur `Room`, pris avant `Task`).
- Le ménage ne bloque ni l'arrivée (simple avertissement) ni la réservation.
- Équipe non réglée ou sans accès aux tâches : la tâche est créée non attribuée, le départ aboutit.

## 2. Tâches récurrentes

- Rythme : chaque jour, certains jours de la semaine, ou un jour du mois (ramené au dernier jour).
- Le planificateur crée la tâche du jour, en heure d'Antananarivo. Jamais de doublon : verrou sur le modèle
  et contrainte unique (modèle, date). Un arrêt de plusieurs jours ne se rattrape pas.
- Une occurrence jamais commencée est annulée quand la suivante est créée, pour ne pas empiler des tâches
  périmées. Une tâche commencée est gardée.
- Heure limite déjà passée à l'enregistrement ou à la reprise : on commence le lendemain.
- Liste de contrôle : copiée dans la tâche. Des points non cochés n'empêchent pas de terminer, car la gérante
  saisit pour des employés sans téléphone.

## 3. Permissions

| Clé | Rôles par défaut |
|---|---|
| `rooms.update_cleaning` | ADMIN, MANAGER, GERANT, HOUSEKEEPING |
| `tasks.manage_templates` | ADMIN, MANAGER |

## 4. Non compris

- Ménage quotidien des chambres occupées, créé chambre par chambre. En attendant, une tâche récurrente
  « Ménage des chambres occupées » peut servir de rappel.
- Contrôle de la chambre par un responsable après le ménage.
- Notifications (lot 2) et statistiques (lot 4).
