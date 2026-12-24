-- Plus de nouvelle facture d'acompte : l'argent reçu avant le séjour s'encaisse sur le brouillon de
-- la facture du séjour (avance 419100). La route POST /invoices/deposit est retirée, sa permission
-- aussi ; les acomptes déjà émis restent lus et déduits au visa du check-out.
-- RolePermission est supprimé en cascade. Idempotent.
DELETE FROM "Permission" WHERE "key" = 'invoices.issue_deposit';
