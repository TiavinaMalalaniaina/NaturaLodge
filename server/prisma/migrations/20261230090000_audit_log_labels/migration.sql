-- Noms des éléments cités et raison d'un refus, pour un journal lisible.
ALTER TABLE "AuditLog" ADD COLUMN "labels" JSONB, ADD COLUMN "error" TEXT;

-- Le fichier d'une preuve de paiement était recopié octet par octet dans le journal ; l'original
-- reste dans "WebsitePaymentProof".
UPDATE "AuditLog" SET "body" = NULL
WHERE "method" = 'POST' AND "path" LIKE '/api/public/reservation-requests/%/proofs%';
