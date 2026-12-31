-- Voir un compte de trésorerie et l'utiliser deviennent deux droits distincts : un rôle peut
-- encaisser ou payer sur un compte dont il ne voit ni le solde ni le relevé. Les lignes existantes
-- gardent leur sens (compte visible) ; sans case cochée, encaissements et remboursements restent
-- permis sur tout compte visible, comme avant. Voir lib/treasuryAccess.ts.
ALTER TABLE "RoleLedgerAccount" ADD COLUMN "canView" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "RoleLedgerAccount" ADD COLUMN "canReceivePayments" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RoleLedgerAccount" ADD COLUMN "canRefund" BOOLEAN NOT NULL DEFAULT false;
