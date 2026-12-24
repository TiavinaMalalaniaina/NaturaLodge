# Conception — Rapport journalier des caisses et comparaison

**Statut :** validée le 21 novembre 2026 (toutes les recommandations du § 10 retenues). Lot 1 et
reprise de l'historique en cours d'implémentation (branche `feature/clotures-caisse`).
**Date :** 21 novembre 2026 · **Base :** version 2.5.2
**Choix de départ :** s'appuyer sur la comptabilité existante (partie double, comptes de
trésorerie `isCashAccount`). Le rapport ne crée pas une deuxième source de vérité : le solde
théorique d'une caisse est toujours celui du grand livre.

---

## 1. Objectif

Chaque soir, savoir **combien il devrait y avoir dans chaque caisse, combien il y a vraiment, et
pourquoi c'est différent**. Puis pouvoir **comparer** les journées entre elles. Concrètement :

- arrêter chaque caisse une fois par jour (« clôture ») : on saisit le montant compté,
  l'application le compare au solde théorique et calcule l'écart ;
- produire un **rapport journalier** : pour chaque caisse, solde d'ouverture, entrées, sorties,
  solde théorique, montant compté, écart ;
- **comparer** : compté contre théorique (l'écart du jour), un jour contre un autre (veille,
  même jour de la semaine précédente), une période contre une autre, et suivre l'évolution des
  écarts dans le temps ;
- repérer vite une caisse non clôturée, un écart qui se répète, une sortie non justifiée.

### Comptes concernés

| Compte | Nom | Dans cette version |
|---|---|---|
| 530000 | Caisse principale | **Oui** : saisie du montant compté |
| 531100 | Petite caisse | **Oui** : saisie du montant compté |
| 517xxx | Mvola, Orange Money | Lot 3 : saisie du solde du relevé opérateur |
| 512xxx | BMOI, BNI | Lot 3 : idem, solde du relevé bancaire |

Toute caisse future (`isCashAccount` avec la méthode `CASH`) est prise en compte sans code
supplémentaire.

### Hors périmètre de cette version

- Clôtures par service (matin / soir) avec passation entre agents : le modèle le permet (§ 9).
- Fonds de caisse fixe avec reversement automatique de l'excédent vers la caisse principale.
- Rapprochement ligne à ligne avec un relevé bancaire ou mobile money importé.

---

## 2. Principes

1. **Le grand livre fait foi pour le théorique.** Solde théorique = Σ débit − Σ crédit des
   `JournalLine` du compte jusqu'à l'instant d'arrêt. Aucun montant n'est ressaisi.
2. **Le comptage fait foi pour le réel.** L'agent saisit un seul montant : le total qu'il a
   compté dans la caisse. Pas de détail par billet ou par pièce.
3. **Arrêt à l'instant du comptage, pas à minuit.** La période d'une clôture va de l'arrêt
   précédent à l'instant où le comptage est enregistré. Un paiement encaissé à 23 h après le
   comptage tombe dans la clôture du lendemain, comme l'argent lui-même.
4. **Un écart validé est passé en comptabilité.** À la validation, une écriture d'écart ramène le
   solde du grand livre au montant compté. La clôture suivante repart donc du montant réellement
   présent.
5. **Une clôture validée est figée.** Ses montants sont enregistrés au moment de la validation.
   Si une écriture antidatée modifie ensuite la période, le rapport le signale, sans réécrire la
   clôture.
6. **Journée locale.** La « date de journée » est calculée dans le fuseau `Indian/Antananarivo`,
   jamais en UTC (aujourd'hui les vues KPI découpent en UTC : un encaissement à 1 h du matin y
   tombe la veille).

---

## 3. Vocabulaire

| Terme | Définition |
|---|---|
| **Clôture** | Arrêt d'une caisse à un instant donné : période couverte, mouvements, solde théorique, comptage, écart. |
| **Date de journée** | Date locale (Antananarivo) de l'instant d'arrêt. Sert au regroupement du rapport journalier. |
| **Instant d'arrêt** (`cutoffAt`) | Moment où le comptage est enregistré. Fin de la période de la clôture et début de la suivante. |
| **Solde d'ouverture** | Solde du grand livre à l'instant d'arrêt de la clôture précédente (après son écriture d'écart). |
| **Solde théorique** | Solde d'ouverture + entrées − sorties de la période. |
| **Montant compté** | Total des espèces présentes dans la caisse, saisi par l'agent. |
| **Écart** | Compté − théorique. Positif : excédent. Négatif : manquant. |

---

## 4. Parcours

### P1 — Clôturer une caisse (agent d'accueil, le soir)

1. Ouvre « Clôture de caisse » et choisit sa caisse. Seules les caisses que son rôle voit
   (`RoleLedgerAccount`) sont proposées.
2. Compte l'argent et saisit le montant total.
3. Par défaut, le comptage est fait **à l'aveugle** : l'agent ne voit pas le solde théorique
   avant d'avoir enregistré son comptage (D3).
4. Enregistre. L'instant d'arrêt est fixé à ce moment. L'application affiche alors le théorique
   et l'écart. Si l'écart n'est pas nul, un commentaire est obligatoire (« client reparti sans
   monnaie », « dépense non saisie »…).
5. Soumet la clôture : statut **Soumise**.

### P2 — Valider une clôture (responsable)

1. Voit la liste des clôtures soumises, l'écart en tête.
2. Ouvre le détail : mouvements de la période groupés par nature et par agent, montant compté,
   commentaire.
3. Peut corriger une erreur évidente avant de valider : ajouter la dépense oubliée (écran
   Dépenses), ce qui recalcule le théorique, ou renvoyer la clôture en recomptage.
4. Valide : l'écart restant est passé en comptabilité (§ 5) et la clôture est figée.

Écart nul et rôle autorisé : l'agent peut valider lui-même en une étape (D4).

### P3 — Consulter le rapport journalier

Une date → un tableau d'une ligne par caisse : ouverture, entrées, sorties, théorique, compté,
écart, statut. Ligne de total. Une caisse sans clôture apparaît **« Non clôturée »** avec son
théorique à minuit. Imprimable (CSS `@media print`, comme la facture) et exportable en CSV.

### P4 — Comparer

Trois modes, sur un même écran :

| Mode | Question | Exemple |
|---|---|---|
| **Jour contre jour** | Qu'est-ce qui a changé ? | Aujourd'hui contre hier, ou contre le même jour la semaine dernière |
| **Période contre période** | La semaine ou le mois est-il meilleur ? | Novembre contre octobre, semaine 47 contre 46 |
| **Tendance** | Les écarts sont-ils ponctuels ou répétés ? | Encaissements et écart par jour sur 30 jours |

Indicateurs comparés, par caisse et au total :

- encaissements clients (paiements), par méthode ;
- remboursements ;
- dépenses payées depuis la caisse, par catégorie ;
- virements entrants et sortants, apports ;
- écart de clôture (somme, nombre de jours avec écart, plus gros écart) ;
- clôtures manquantes ;
- écart par agent ayant compté (sur une période).

### P5 — Oubli de clôture

Si une journée n'est pas clôturée, la clôture suivante couvre toute la période depuis le dernier
arrêt (plusieurs jours). Le rapport affiche les jours intermédiaires « Non clôturés ». Une carte
du tableau de bord des responsables signale la veille non clôturée.

---

## 5. Calculs

### Mouvements d'une période

Toutes les `JournalLine` du compte dont `entry.date` est dans `]arrêt précédent, cutoffAt]`.
Elles sont classées par `JournalEntry.source` :

| Nature (rapport) | Source | Sens sur la caisse |
|---|---|---|
| Encaissements clients | `PAYMENT` (montant positif) | Entrée |
| Remboursements clients | `PAYMENT` (montant négatif, trop-perçu rendu) | Sortie |
| Annulations de paiement | `PAYMENT_VOID` | Sortie |
| Dépenses | `EXPENSE` | Sortie (détail par catégorie via `relatedExpenseId`) |
| Virements | `TRANSFER` | Entrée ou sortie selon la ligne |
| Apports | `CONTRIBUTION` | Entrée |
| Écritures manuelles | `MANUAL` | Selon la ligne |
| Écarts de caisse | `CASH_ADJUSTMENT` (nouvelle) | Selon le signe |

Entrées = Σ `debit`, sorties = Σ `credit` des lignes du compte. L'agent est `entry.postedById`.

### Solde théorique et écart

```
ouverture  = Σ(debit − credit) du compte pour entry.date ≤ arrêt précédent
théorique  = ouverture + entrées − sorties
compté     = montant saisi par l'agent
écart      = compté − théorique
```

Pour la première clôture d'une caisse, il n'y a pas d'arrêt précédent : l'ouverture est le solde
depuis l'origine du compte.

### Écriture d'écart (à la validation)

| Cas | Débit | Crédit |
|---|---|---|
| Manquant (écart < 0) | 658000 Écarts de caisse (charge) | Caisse |
| Excédent (écart > 0) | Caisse | 758000 Écarts de caisse (produit) |

`source: CASH_ADJUSTMENT`, `date = cutoffAt`, mémo « Écart de clôture CL-2026-0042 ». Comptes 658000
et 758000 à créer (seed + migration idempotente), libellés à confirmer avec le comptable (D2).

### Dérive après validation

Le rapport recalcule le théorique depuis le grand livre et le compare au montant figé. S'ils
diffèrent, la clôture porte le badge **« Modifiée après clôture »** avec la différence. Cela
n'arrive que pour une écriture datée dans une période déjà close (`postEntry` avec `date`,
script de rattrapage). Rien n'est réécrit automatiquement.

---

## 6. Modèle de données

```prisma
enum CashClosingStatus {
  DRAFT       // comptage en cours
  SUBMITTED   // comptage enregistré, en attente de validation
  VALIDATED   // figée, écart passé en comptabilité
}

model CashClosing {
  id              String            @id @default(cuid())
  number          String            @unique          // CL-2026-0001 (documentNumber.ts)
  account         LedgerAccount     @relation(fields: [accountId], references: [id])
  accountId       String
  businessDate    DateTime          @db.Date         // date locale de cutoffAt
  periodStart     DateTime?                          // cutoffAt de la clôture précédente (null : origine)
  cutoffAt        DateTime?                          // fixé à l'enregistrement du comptage
  status          CashClosingStatus @default(DRAFT)
  source          CashClosingSource @default(APP)   // IMPORT : reprise des rapports Messenger (§ 9 bis)

  countedBalance  Int?                               // montant total compté, saisi par l'agent

  // Figés à la validation (le rapport ne les recalcule jamais) :
  openingBalance  Int?
  totalIn         Int?
  totalOut        Int?
  expectedBalance Int?
  difference      Int?

  comment         String?
  countedBy       User?             @relation("CashClosingCountedBy", fields: [countedById], references: [id])
  countedById     String?
  validatedBy     User?             @relation("CashClosingValidatedBy", fields: [validatedById], references: [id])
  validatedById   String?
  validatedAt     DateTime?
  adjustmentEntryId String?         @unique          // JournalEntry CASH_ADJUSTMENT

  createdAt       DateTime          @default(now())
  updatedAt       DateTime          @updatedAt

  @@unique([accountId, businessDate])                // v1 : une clôture par caisse et par jour (D5)
  @@index([businessDate])
}
```

`countedBalance` est saisi au comptage (`DRAFT` → `SUBMITTED`) ; les autres montants sont figés à
la validation.

```prisma
enum CashClosingSource {
  APP      // clôture faite dans l'application
  IMPORT   // rapport historique importé : indicatif, lecture seule, jamais comptabilisé
}

// Lignes déclarées d'un rapport importé (les clôtures APP lisent leurs mouvements dans le grand livre).
model CashClosingDeclaredLine {
  id        String      @id @default(cuid())
  closing   CashClosing @relation(fields: [closingId], references: [id], onDelete: Cascade)
  closingId String
  direction String      // RECEIPT | EXPENSE | HANDOVER
  kind      String      // ROOM | SALE | CANCELLATION_FEE | LOAN | SALARY | OTHER
  label     String
  amount    Int?
  rooms     String[]

  @@index([closingId])
}
```

Et `JournalSource` reçoit `CASH_ADJUSTMENT`.

### Règles de cohérence

- **Une seule clôture non validée par caisse.** Création sous `pg_advisory_xact_lock`
  (`LOCK_KEYS.cashClosing`), puis verrou `FOR UPDATE` sur la ligne `CashClosing` pour la saisie,
  la soumission et la validation : jamais de saisie pendant une validation, jamais de double
  validation (même schéma que `InventoryCount`).
- **Ordre des arrêts.** `cutoffAt` doit être postérieur au `cutoffAt` de la dernière clôture
  validée de la caisse.
- **Contrainte en base** : `CHECK ("countedBalance" >= 0)`.
- **Montants figés** : écrits une fois, dans la transaction de validation, avec l'écriture d'écart.
  Le service refuse toute modification d'une clôture `VALIDATED`.
- **Commentaire obligatoire** si `difference ≠ 0` au moment de la soumission.
- **Recomptage** : un responsable remet une clôture `SUBMITTED` en `DRAFT`. Le montant compté est
  effacé et `cutoffAt` remis à null, puis refixé au nouvel enregistrement.

---

## 7. API

Toutes les routes : `authenticate` + `can(...)`, schémas Zod dans `validation/cashClosing.schema.ts`,
logique dans `services/cashClosing.service.ts`. La visibilité des caisses réutilise
`lib/treasuryAccess.ts`.

| Méthode | Route | Rôle |
|---|---|---|
| `POST` | `/api/cash-closings` | Ouvre (ou reprend) la clôture `DRAFT` d'une caisse |
| `PUT` | `/api/cash-closings/:id/count` | Enregistre le montant compté, fixe `cutoffAt` |
| `POST` | `/api/cash-closings/:id/submit` | Soumet (commentaire exigé si écart) |
| `POST` | `/api/cash-closings/:id/recount` | Repasse en `DRAFT` |
| `POST` | `/api/cash-closings/:id/validate` | Valide, passe l'écriture d'écart, fige |
| `GET` | `/api/cash-closings/:id` | Détail : montant compté, mouvements groupés, théorique (masqué en comptage à l'aveugle) |
| `GET` | `/api/cash-closings?from&to&accountId&status` | Liste |
| `GET` | `/api/cash-closings/daily?date=` | Rapport journalier (caisses d'espèces visibles). Sans `cash.view_reports` : jour même uniquement, sans les soldes des caisses non clôturées |
| `GET` | `/api/reports/cash-compare?mode=day\|period&a=…&b=…` | Comparaison de deux jours ou deux périodes |
| `GET` | `/api/reports/cash-trend?from&to&accountId` | Série quotidienne (encaissements, sorties, écart) |
| `GET` | `/api/reports/cash-daily.csv?date=` | Export |

Les rapports agrègent par date locale avec
`(je."date" AT TIME ZONE 'UTC' AT TIME ZONE 'Indian/Antananarivo')::date` dans une requête SQL
dédiée. La vue `kpi_ledger_daily`, qui découpe en UTC, n'est pas réutilisée.

---

## 8. Permissions

Déclarées dans `prisma/seedPermissions.ts` **et** dans une migration SQL idempotente
(`INSERT … ON CONFLICT DO NOTHING`), comme l'exige `CLAUDE.md`.

| Clé | Description | Rôles par défaut |
|---|---|---|
| `cash.count` | Ouvrir, compter et soumettre la clôture d'une caisse visible | ADMIN, MANAGER, GERANT |
| `cash.view_expected_before_count` | Voir le théorique avant d'avoir compté (lève le comptage à l'aveugle) | ADMIN, MANAGER |
| `cash.validate` | Valider une clôture, demander un recomptage | ADMIN, MANAGER |
| `cash.view_reports` | Rapport journalier, comparaison, tendance, export | ADMIN, MANAGER |

Un rôle ne compte et ne voit que les caisses que `RoleLedgerAccount` lui ouvre
(`ledger.access_all_accounts` lève la restriction, comme aujourd'hui).

---

## 9. Écrans

Les flux de document complet sont des **pages**, selon la convention du projet. Les modales sont
réservées aux confirmations.

| Écran | Route | Contenu |
|---|---|---|
| **Clôtures** | `/treasury/closings` | Grille jours × caisses : statut (non clôturée / en cours / soumise / validée) et écart coloré. Bouton « Clôturer ma caisse ». |
| **Clôture** | `/treasury/closings/:id` | Un champ « Montant compté ». Après comptage : ouverture, mouvements groupés par nature (repliables, détail par agent), théorique, écart, commentaire. Actions selon le statut et les droits. Pensée d'abord pour le téléphone : grand champ numérique, clavier `inputMode="numeric"`. |
| **Rapport journalier** | `/reports/cash-daily` | Sélecteur de date (‹ jour ›). Tableau par caisse + total. Impression, export CSV. |
| **Comparaison** | `/reports/cash-compare` | Onglets Jour / Période / Tendance. Deux colonnes A et B avec écart en valeur et en % (réutilise `CompareRow` et `DeltaBadge`). Tendance : barres des encaissements par jour, ligne de l'écart. |
| **Tableau de bord** | `/dashboard` | Carte « Caisses » : clôtures de la veille manquantes ou en attente de validation, écart cumulé du mois. |

Textes via `t()` dans `en.json`, `fr.json` et `mg.json`. Choix des caisses avec `SearchSelect`.

---

## 9 bis. Reprise de l'historique (rapports Messenger)

Avant l'application, la gérance envoyait chaque soir un rapport dans la conversation Messenger
« Natura lodge gérance » : ouverture, recettes (par chambre), dépenses, fermeture, remise au
responsable, solde de la petite caisse, remarque. Trois mois de rapports (29/08 → 16/11/2026,
57 rapports, 56 retenus) sont repris pour que la comparaison couvre aussi cette période.

### Lecture

`server/scripts/gerance/parseRapportsGerance.ts` lit le texte brut (un rapport par ligne,
« ¦ » = retour à la ligne) et produit un JSON structuré, sans rien écrire en base. Il gère les
variantes de rédaction : montants « 1.577.000ar », « 85 000 Ar », « 421.000fmg/ 84.200Ar » ; dates
« 29/08/2026 », « DU 26 octobre », année erronée (« 2024 ») ; recette remise directement au
responsable ; dépense notée sous Recette ; rapport corrigé envoyé deux fois le même jour (le
dernier l'emporte) ; fermeture notée avant ou après la remise au responsable.

Les dépenses non marquées « petite caisse » mais qui ne font pas bouger la caisse principale
alors que la petite caisse baisse du même montant (savon, clous, frais de course…) sont
rattachées à la petite caisse, avec une remarque.

Le fichier source et le JSON contiennent des données réelles (noms, montants) : ils restent hors
du dépôt (`.gitignore`).

### Ce que les contrôles font ressortir

25 des 56 rapports retenus ont au moins une remarque. Ce sont exactement les écarts que la
comparaison doit rendre visibles :

| Type | Exemple |
|---|---|
| Ouverture ≠ reste de la veille | 05/09 : ouverture 799 000 Ar, la veille finissait à 509 000 Ar |
| Fermeture ≠ ouverture + recettes − dépenses | 01/09 : recettes comptées dans l'ouverture puis à nouveau en recette |
| Mouvement entre caisses non déclaré | 04/10 : 103 500 Ar → 0 = tôles 60 000 Ar + 43 500 Ar passés en petite caisse |
| Petite caisse réapprovisionnée sans trace | 25/09 (+98 000 Ar), 11/10 (+40 000 Ar) |
| Sortie de petite caisse sans dépense | 19/09 (11 000 Ar), 29/09 (8 000 Ar) |
| Recette non chiffrée | 30/08 : chambres payées directement au responsable |
| Jours sans rapport | 11-18/09, 23-25/10, 01-11/11 |

### Import : à titre indicatif, non comptabilisé

Décision du 21/11/2026 : les rapports repris sont **purement indicatifs**. Ils servent à consulter
et à comparer, jamais à compter :

- aucune `JournalEntry`, aucun `Payment`, aucune `Expense` n'est créé ; les soldes de trésorerie,
  le bilan, le compte de résultat, le grand livre, l'export CSV et les KPI restent inchangés ;
- une clôture importée ne sert jamais d'arrêt précédent à une clôture de l'application : la
  première clôture `APP` d'une caisse part du solde du grand livre, pas du reste déclaré ;
- à l'écran, chaque clôture importée porte le badge **« Indicatif — non comptabilisé »**, et le
  rapport journalier comme la comparaison distinguent ces journées des clôtures réelles ;
- l'import est rejouable : il remplace les clôtures `IMPORT` existantes sans toucher aux autres.

Les rapports importés deviennent des clôtures historiques en lecture seule, `source = IMPORT`,
une par caisse et par jour (caisse principale et petite caisse) :

- `openingBalance`, `countedBalance` (reste en caisse déclaré), `difference` : valeurs du rapport ;
- `expectedBalance` : ouverture + recettes − dépenses − remise **déclarées** ;
- lignes déclarées (libellé, montant, nature : chambre, vente, frais d'annulation, prêt, salaire,
  autre ; chambres citées) dans une table `CashClosingDeclaredLine`, pour les afficher et les
  comparer ;
- remarques de contrôle et remarque de la gérance conservées ;
- aucun effet comptable (voir ci-dessus) : les paiements de la période sont déjà dans
  l'application (D10), et les dépenses déclarées ne sont pas recréées (D11).

Ces clôtures alimentent le rapport journalier et la comparaison. Pour cette période, la
comparaison ajoute « déclaré dans le rapport » contre « enregistré dans l'application »
(paiements et dépenses des mêmes jours), quand l'application contient des données.

## 10. Découpage, tests et décisions

### Lots

| Lot | Contenu |
|---|---|
| **1 — Clôture des espèces** | Modèle, migration (enum, table, `CHECK`, comptes 658000/758000, permissions), service et API de clôture, écran Clôture et liste, écriture d'écart, rapport journalier (écran, impression). |
| **2 — Comparaison** | Rapport de comparaison jour/jour et période/période, tendance, export CSV, carte du tableau de bord, badge « Modifiée après clôture ». |
| **3 — Au-delà des espèces** | Mvola, Orange Money et banques : « solde du relevé » saisi à la place du montant compté, même calcul d'écart. Notification push des clôtures manquantes (`staffPush`, `lib/scheduler.ts`). Clôtures par service (retrait de l'unicité par jour). |

### Tests d'intégration à prévoir (Vitest + vrai Postgres)

- Théorique = ouverture + chaque nature de mouvement (paiement, remboursement négatif,
  annulation, dépense, virement avec frais côté source, apport, écriture manuelle).
- Coupure : une écriture postérieure à `cutoffAt` appartient à la clôture suivante ; ouverture
  de la suivante = compté de la précédente après écriture d'écart.
- Validation : écriture équilibrée sur 658000/758000, solde du grand livre = compté, montants
  figés, `adjustmentEntryId` renseigné ; écart nul : aucune écriture.
- Concurrence : deux ouvertures simultanées sur une caisse → une seule clôture ; validation
  concurrente avec une saisie → sérialisées ; double validation refusée.
- Écart non nul sans commentaire : soumission refusée (409).
- Comptage à l'aveugle : `GET /:id` ne renvoie pas le théorique en `DRAFT` sans
  `cash.view_expected_before_count`.
- Visibilité : un rôle limité par `RoleLedgerAccount` ne peut ni ouvrir ni lire la clôture d'une
  autre caisse.
- Jour local : une écriture à 00 h 30 heure d'Antananarivo est rattachée à ce jour-là, pas à la
  veille.
- Import indicatif : après import, aucune `JournalEntry`, `Payment` ni `Expense` créé, soldes
  de trésorerie identiques ; la première clôture `APP` part du grand livre, pas du reste déclaré ;
  un second import remplace les clôtures `IMPORT` sans doublon.
- Oubli : une clôture après deux jours sans arrêt couvre toute la période ; le rapport des jours
  intermédiaires les marque « Non clôturés ».

### Décisions à valider

| # | Question | Recommandation |
|---|---|---|
| **D1** | Arrêt à minuit ou à l'instant du comptage ? | **Instant du comptage.** L'argent compté à 21 h ne contient pas le paiement de 22 h ; un arrêt à minuit créerait un faux écart chaque fois. |
| **D2** | L'écart validé passe-t-il en comptabilité ? | **Oui — retenu le 21/11/2026** pour les clôtures faites dans l'application ; l'historique importé reste indicatif (§ 9 bis). Comptes 658000 / 758000. Sinon le théorique traîne les anciens écarts et chaque jour hérite de ceux de la veille. Libellés et numéros à confirmer avec le comptable. |
| **D3** | Comptage à l'aveugle ? | **Oui pour l'accueil**, non pour les responsables. C'est la pratique courante : on ne « cherche » pas à tomber juste. |
| **D4** | Qui valide ? | **Un responsable** dès qu'il y a un écart. Écart nul : validation directe possible par qui a `cash.validate`. |
| **D5** | Une clôture par jour ou par service ? | **Par jour** en v1 (contrainte d'unicité), le modèle par période permet de passer aux services en retirant la contrainte. |
| **D6** | Mobile money et banques dès la v1 ? | **Non.** Les espèces sont le vrai risque ; les relevés opérateurs viennent au lot 3 avec le même mécanisme. |
| **D7** | Rouvrir une clôture validée ? | **Non.** Une correction passe par une écriture manuelle justifiée, visible dans la clôture suivante. Sinon les montants imprimés et transmis ne seraient plus fiables. |
| **D8** | Seuil d'alerte sur l'écart ? | Signaler en rouge tout écart supérieur à **5 000 Ar** ou trois jours d'écart sur sept. Valeur à ajuster après un mois d'usage. |
| **D9** | Corriger aussi les vues KPI, qui découpent les journées en UTC ? | **Oui, séparément.** Ce n'est pas bloquant pour les caisses, qui ont leur propre requête, mais les KPI quotidiens sont aujourd'hui décalés de 3 h. |
| **D10** | Les paiements et dépenses d'août à novembre sont-ils déjà saisis dans l'application ? | **Oui, en grande partie** (réponse du 21/11/2026). L'import ne crée que des clôtures historiques, sans écriture ; la comparaison « déclaré dans le rapport / enregistré dans l'application » devient le contrôle principal de cette période. |
| **D11** | Créer les dépenses de l'historique dans l'application ? | **Non** (décision du 21/11/2026) : l'historique est indicatif, non comptabilisé. À reconsidérer plus tard, ligne par ligne, si besoin. |
| **D12** | « Encaissé à Sahondra » / « payé à … » : vers quoi ? | **Un retrait envoyé vers un autre compte** (21/11/2026). Dans l'application : un virement depuis la caisse (nature « Virements sortants » de la clôture). Dans l'import : une ligne « Remise vers un autre compte », comptée en sortie de la caisse principale. |
