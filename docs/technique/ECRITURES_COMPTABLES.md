# Écritures comptables par opération

Ce document indique, pour chaque opération de l'application, l'écriture passée au grand livre : quels comptes sont débités (D) et crédités (C). Il décrit le code actuel. Chaque écriture porte une `source` (`JournalSource`), consultable dans le relevé et l'export CSV.

Montants en ariary, entiers. « Trésorerie » désigne le compte réel choisi à la saisie : caisse, banque ou mobile money (voir [Comptes utilisés](#comptes-utilisés)).

Une opération qui n'apparaît pas ici ne passe **aucune écriture**. C'est le cas des brouillons de facture, des mouvements d'inventaire et des clôtures de caisse importées.

## Comptes utilisés

| Code | Compte | Nature |
| --- | --- | --- |
| 101000 | Capital / apports propriétaire | Capitaux propres |
| 411000 | Clients | Actif (créance) |
| 419100 | Clients — avances et acomptes reçus | Passif |
| 4457000 | TVA collectée | Passif |
| 512100 | BMOI | Trésorerie (virement bancaire) |
| 512200 | BNI | Trésorerie (virement bancaire) |
| 517100 | Mvola | Trésorerie (Mvola) |
| 517200 | Orange Money 0323763499 | Trésorerie (Orange Money) |
| 517300 | Orange Money 0323762757 | Trésorerie (Orange Money) |
| 530000 | Caisse principale | Trésorerie (espèces) |
| 531100 | Petite caisse | Trésorerie (espèces) |
| 606100 | Achats de fournitures | Charge |
| 606200 | Eau, électricité | Charge |
| 615000 | Entretien et réparations | Charge |
| 623000 | Publicité, marketing | Charge |
| 627000 | Frais bancaires et de transfert | Charge |
| 628000 | Autres charges | Charge |
| 641000 | Rémunérations du personnel | Charge |
| 658000 | Écarts de caisse (manquants) | Charge |
| 706000 | Prestations d'hébergement | Produit |
| 708500 | Frais d'annulation retenus | Produit |
| 709000 | Rabais, remises et ristournes accordés | Produit (en diminution) |
| 758000 | Écarts de caisse (excédents) | Produit |

Ce sont les comptes créés par le seed (`server/prisma/seedChartOfAccounts.ts`). Un ADMIN peut en ajouter depuis l'écran Plan comptable.

## Vue d'ensemble

| Opération | Débit | Crédit | Source |
| --- | --- | --- | --- |
| Encaissement sur le brouillon de séjour (avant le départ) | Trésorerie | 419100 | `PAYMENT` |
| Visa de la facture de séjour (au check-out) | 411000 | 706000 + 4457000 | `INVOICE` |
| Rapprochement des avances, au visa | 419100 | 411000 | `INVOICE` |
| Encaissement après le visa | Trésorerie | 411000 | `PAYMENT` |
| Remboursement d'un trop-perçu | 411000 | Trésorerie | `PAYMENT` |
| Remboursement sur un avoir | 411000 | Trésorerie | `PAYMENT` |
| Annulation d'un encaissement | 419100 ou 411000 | Trésorerie | `PAYMENT_VOID` |
| Avoir sur une facture de séjour | 706000 + 4457000 | 411000 | `CREDIT_NOTE` |
| Part retenue en frais d'annulation | 706000 | 708500 | `CREDIT_NOTE` |
| Ligne ajoutée après le visa | 411000 | 706000 | `INVOICE` |
| Remise ajoutée après le visa | 709000 | 411000 | `INVOICE` |
| Correction de TVA après le visa | 411000 | 4457000 | `INVOICE` |
| Dépense | Charge de la catégorie | Trésorerie | `EXPENSE` |
| Virement entre trésoreries | Trésorerie d'arrivée (+ 627000 pour les frais) | Trésorerie de départ | `TRANSFER` |
| Apport | Trésorerie | 101000 | `CONTRIBUTION` |
| Écart de caisse manquant | 658000 | Caisse | `CASH_ADJUSTMENT` |
| Écart de caisse excédentaire | Caisse | 758000 | `CASH_ADJUSTMENT` |

Les lignes « ajoutée », « remise » et « correction » sont données dans le sens d'une hausse. Une baisse passe l'écriture inverse. Le détail de chaque cas suit.

## Séjour : du brouillon au visa

### 1. Création de la réservation

Un brouillon de facture est créé avec la réservation. **Aucune écriture** : un brouillon n'a pas de numéro et n'est pas au grand livre. Il en va de même pour toute modification du brouillon (chambres, dates, suppléments, lignes, remises, TVA).

### 2. Encaissement avant le départ (acompte, avance)

L'argent est reçu sur le brouillon. Il n'existe pas encore de créance : la somme attend au passif.

| Compte | Débit | Crédit |
| --- | --- | --- |
| Trésorerie qui reçoit l'argent | montant | |
| 419100 Clients — avances reçues | | montant |

Source `PAYMENT`. Code : `invoice.service.ts: addPayment`.

### 3. Visa au check-out

Le check-out vise automatiquement la facture (`validateInTx`). La créance, le chiffre d'affaires et la TVA sont constatés à la fin de la prestation.

| Compte | Débit | Crédit |
| --- | --- | --- |
| 411000 Clients | total TTC | |
| 706000 Prestations d'hébergement | | total HT |
| 4457000 TVA collectée | | TVA (si non nulle) |

Source `INVOICE`.

> Le total HT est **net des remises** présentes au moment du visa. Au visa, les remises sont donc comptées en moins de 706000, et non en 709000. Les remises ajoutées ou modifiées après le visa passent, elles, par 709000 (voir plus bas).

### 4. Rapprochement des avances, au même moment

Si de l'argent a été encaissé sur le brouillon, une deuxième écriture le rapproche de la créance qui vient d'être constatée :

| Compte | Débit | Crédit |
| --- | --- | --- |
| 419100 Clients — avances reçues | avances | |
| 411000 Clients | | avances |

Source `INVOICE`.

Exemple : séjour de 300 000 Ar TTC (250 000 HT + 50 000 TVA), avec un acompte de 100 000 Ar reçu par Mvola.

| Étape | Débit | Crédit |
| --- | --- | --- |
| Acompte | 517100 Mvola 100 000 | 419100 100 000 |
| Visa | 411000 300 000 | 706000 250 000, 4457000 50 000 |
| Rapprochement | 419100 100 000 | 411000 100 000 |
| Solde réglé en espèces | 530000 Caisse 200 000 | 411000 200 000 |

Résultat : 411000 et 419100 sont soldés, 706000 et 4457000 portent le séjour, et l'argent est réparti entre Mvola et la caisse.

### 5. Encaissement après le visa

| Compte | Débit | Crédit |
| --- | --- | --- |
| Trésorerie | montant | |
| 411000 Clients | | montant |

Source `PAYMENT`.

## Modifications après le visa

Une facture visée reste modifiable et suit le séjour. Chaque variation passe une écriture correctrice, jamais une modification de l'écriture d'origine.

### Le séjour change (chambres, dates, suppléments, remises en %)

`syncInvoiceWithBooking` recalcule la facture et passe une seule écriture avec les écarts :

| Écart | Hausse | Baisse |
| --- | --- | --- |
| Lignes de séjour | 706000 au crédit | 706000 au débit |
| Remises en pourcentage | 709000 au débit (remise plus forte) | 709000 au crédit (remise plus faible) |
| TVA recalculée | 4457000 au crédit | 4457000 au débit |
| Contrepartie | 411000 au débit de la variation nette | 411000 au crédit de la variation nette |

Source `INVOICE`, mémo « Séjour modifié ».

### Ligne manuelle ou remise ajoutée, modifiée ou retirée

`applyInvoiceItemDelta` :

| Type de ligne | Hausse du total | Baisse du total |
| --- | --- | --- |
| Charge libre (dégâts, service…) | 411000 D / 706000 C | 706000 D / 411000 C |
| Remise (montant négatif ou pourcentage) | 411000 D / 709000 C | 709000 D / 411000 C |

Source `INVOICE`. Une remise ajoutée fait baisser le total : elle passe donc 709000 D / 411000 C.

La ligne est passée pour son montant, sans écriture de TVA immédiate. La TVA est recalculée à la prochaine resynchronisation du séjour (modification de chambres, de dates ou de suppléments), qui passe alors l'écart sur 4457000.

### Correction manuelle de la TVA

`PATCH /invoices/:id` avec un nouveau `taxAmount` :

| Cas | Débit | Crédit |
| --- | --- | --- |
| TVA en hausse | 411000 | 4457000 |
| TVA en baisse | 4457000 | 411000 |

Source `INVOICE`, mémo « Ajustement TVA ».

## Remboursements et annulations de paiements

### Remboursement d'un trop-perçu

Le client a payé plus que dû (paiement en trop, séjour réduit après paiement). Le remboursement est un paiement négatif.

| Compte | Débit | Crédit |
| --- | --- | --- |
| 411000 Clients | montant | |
| Trésorerie qui rend l'argent | | montant |

Source `PAYMENT`. Code : `refundOverpayment`.

### Remboursement sur un avoir

Même écriture : 411000 D / trésorerie C. Source `PAYMENT`. Le montant est plafonné à ce qui reste à rendre (`refundableOn`).

### Annulation d'un paiement

Contre-passation exacte du paiement d'origine. Le paiement passe au statut `REFUNDED`, et l'écriture d'origine n'est jamais supprimée.

| Paiement annulé | Débit | Crédit |
| --- | --- | --- |
| Encaissement sur un brouillon non visé | 419100 | Trésorerie |
| Encaissement sur une facture visée | 411000 | Trésorerie |
| Remboursement (trop-perçu ou avoir) | Trésorerie | 411000 |

Source `PAYMENT_VOID`. Code : `voidPayment`.

## Annulation d'une facture ou d'une réservation

### Avoir sur une facture de séjour

L'avoir extourne la facture :

| Compte | Débit | Crédit |
| --- | --- | --- |
| 706000 Prestations d'hébergement | HT de l'avoir | |
| 4457000 TVA collectée | TVA de l'avoir | |
| 411000 Clients | | TTC de l'avoir |

Puis, s'il y a une part retenue (frais d'annulation) :

| Compte | Débit | Crédit |
| --- | --- | --- |
| 706000 Prestations d'hébergement | part retenue HT | |
| 708500 Frais d'annulation retenus | | part retenue HT |

Source `CREDIT_NOTE`. La TVA de la part retenue reste collectée. L'avoir n'a d'effet comptable qu'à son visa.

### Annulation d'une réservation

`cancelInvoiceForBooking` :

| Situation du brouillon | Effet comptable |
| --- | --- |
| Aucun paiement | Brouillon supprimé. Aucune écriture |
| Seulement des paiements déjà annulés | Brouillon marqué annulé. Aucune nouvelle écriture |
| Argent reçu | Brouillon visé (écritures 3 et 4 ci-dessus), puis annulé par un avoir (écritures de l'avoir). Le remboursement éventuel se passe ensuite sur l'avoir |

## Trésorerie et dépenses

### Dépense

| Compte | Débit | Crédit |
| --- | --- | --- |
| Compte de charge de la catégorie | montant | |
| Trésorerie qui paie | | montant |

Source `EXPENSE`. Code : `expense.service.ts`.

Annulation : contre-passation exacte de cette écriture, datée du jour de l'annulation. Source `EXPENSE_VOID`. L'écriture d'origine n'est jamais supprimée.

Correspondance des catégories créées par le seed. Un ADMIN peut en créer d'autres, chacune liée à un compte de charge.

| Catégorie | Compte |
| --- | --- |
| Fournitures | 606100 |
| Eau, électricité | 606200 |
| Entretien et réparations | 615000 |
| Publicité, marketing | 623000 |
| Rémunérations du personnel | 641000 |
| Autres charges | 628000 |

Un achat d'inventaire s'enregistre comme une dépense. Le mouvement de stock lui-même ne passe aucune écriture.

### Virement entre trésoreries

| Compte | Débit | Crédit |
| --- | --- | --- |
| Trésorerie d'arrivée | montant | |
| 627000 Frais bancaires et de transfert | frais (si saisis) | |
| Trésorerie de départ | | montant + frais |

Source `TRANSFER`. Code : `ledger.service.ts: transfer`. Les deux comptes doivent être des trésoreries.

### Apport externe

Argent injecté par le propriétaire.

| Compte | Débit | Crédit |
| --- | --- | --- |
| Trésorerie qui reçoit | montant | |
| 101000 Capital / apports | | montant |

Source `CONTRIBUTION`.

### Clôture de caisse validée

Écart = compté − théorique, passé à la date du comptage (`cutoffAt`).

| Écart | Débit | Crédit |
| --- | --- | --- |
| Manquant (compté < théorique) | 658000 Écarts de caisse (manquants) | Caisse clôturée |
| Excédent (compté > théorique) | Caisse clôturée | 758000 Écarts de caisse (excédents) |
| Nul | Aucune écriture | |

Source `CASH_ADJUSTMENT`. Code : `cashClosing.service.ts`. Les clôtures importées (`source = IMPORT`) ne passent jamais d'écriture.

## Factures d'acompte (historique)

L'application n'émet plus de facture d'acompte. Les acomptes déjà émis (`ACO-…`) ont passé, et passent encore jusqu'à la fin de leur séjour, les écritures suivantes :

| Opération | Débit | Crédit | Source |
| --- | --- | --- | --- |
| Visa de l'acompte | 411000 | 419100 | `INVOICE` |
| Encaissement de l'acompte | Trésorerie | 411000 | `PAYMENT` |
| Imputation au visa de la facture de séjour | 419100 | 411000 | `INVOICE` |
| Avoir sur un acompte non imputé | 419100 (montant de l'acompte) | 411000 (part remboursée), 708500 (part retenue) | `CREDIT_NOTE` |

Les écritures `INVOICE_CANCEL` de l'historique viennent d'un ancien mode d'annulation. Elles ne sont plus produites.

## Point à valider avec le comptable

Les remises n'ont pas toujours le même traitement :

- présentes au visa, elles sont comptées **en moins de 706000** ;
- ajoutées ou modifiées après le visa, elles passent **en 709000**.

Le total des produits reste juste, mais la répartition entre 706000 et 709000 dépend du moment où la remise a été saisie. Si le comptable veut toutes les remises en 709000, le visa (`validateInTx`) doit créditer 706000 du brut et débiter 709000 des remises.
