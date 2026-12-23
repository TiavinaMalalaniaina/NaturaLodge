-- Clôtures de caisse : lot 1 de docs/conception/CAISSES.md.
-- CreateEnum
CREATE TYPE "CashClosingStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'VALIDATED');

-- CreateEnum
CREATE TYPE "CashClosingSource" AS ENUM ('APP', 'IMPORT');

-- AlterEnum
ALTER TYPE "JournalSource" ADD VALUE 'CASH_ADJUSTMENT';

-- CreateTable
CREATE TABLE "CashClosing" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "businessDate" DATE NOT NULL,
    "status" "CashClosingStatus" NOT NULL DEFAULT 'DRAFT',
    "source" "CashClosingSource" NOT NULL DEFAULT 'APP',
    "periodStart" TIMESTAMP(3),
    "cutoffAt" TIMESTAMP(3),
    "countedBalance" INTEGER,
    "openingBalance" INTEGER,
    "totalIn" INTEGER,
    "totalOut" INTEGER,
    "expectedBalance" INTEGER,
    "difference" INTEGER,
    "comment" TEXT,
    "countedById" TEXT,
    "validatedById" TEXT,
    "validatedAt" TIMESTAMP(3),
    "adjustmentEntryId" TEXT,
    "importWarnings" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashClosing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashClosingDeclaredLine" (
    "id" TEXT NOT NULL,
    "closingId" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" INTEGER,
    "rooms" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "CashClosingDeclaredLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "CashClosing_number_key" ON "CashClosing"("number");

-- CreateIndex
CREATE UNIQUE INDEX "CashClosing_adjustmentEntryId_key" ON "CashClosing"("adjustmentEntryId");

-- CreateIndex
CREATE INDEX "CashClosing_businessDate_idx" ON "CashClosing"("businessDate");

-- CreateIndex
CREATE INDEX "CashClosing_status_idx" ON "CashClosing"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CashClosing_accountId_businessDate_key" ON "CashClosing"("accountId", "businessDate");

-- CreateIndex
CREATE INDEX "CashClosingDeclaredLine_closingId_idx" ON "CashClosingDeclaredLine"("closingId");

-- AddForeignKey
ALTER TABLE "CashClosing" ADD CONSTRAINT "CashClosing_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashClosing" ADD CONSTRAINT "CashClosing_countedById_fkey" FOREIGN KEY ("countedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashClosing" ADD CONSTRAINT "CashClosing_validatedById_fkey" FOREIGN KEY ("validatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashClosingDeclaredLine" ADD CONSTRAINT "CashClosingDeclaredLine_closingId_fkey" FOREIGN KEY ("closingId") REFERENCES "CashClosing"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "CashClosing" ADD CONSTRAINT "CashClosing_countedBalance_check"
  CHECK ("countedBalance" IS NULL OR "countedBalance" >= 0);

-- Comptes d'écart de caisse (D2). Idempotent : prisma/seedChartOfAccounts.ts déclare les mêmes.
INSERT INTO "LedgerAccount" ("id", "code", "name", "type", "updatedAt") VALUES
  (md5(random()::text || clock_timestamp()::text || '658'), '658000', 'Écarts de caisse (manquants)', 'EXPENSE', CURRENT_TIMESTAMP),
  (md5(random()::text || clock_timestamp()::text || '758'), '758000', 'Écarts de caisse (excédents)', 'REVENUE', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

-- Permissions des clôtures de caisse. Idempotent : prisma/seedPermissions.ts déclare les mêmes.
INSERT INTO "Permission" ("id", "key", "domain", "description") VALUES
  (md5(random()::text || clock_timestamp()::text || '1'), 'cash.count',                      'cash', 'Ouvrir, compter et soumettre la clôture d''une caisse visible'),
  (md5(random()::text || clock_timestamp()::text || '2'), 'cash.view_expected_before_count', 'cash', 'Voir le solde théorique avant d''avoir compté (lève le comptage à l''aveugle)'),
  (md5(random()::text || clock_timestamp()::text || '3'), 'cash.validate',                   'cash', 'Valider une clôture de caisse ou demander un recomptage'),
  (md5(random()::text || clock_timestamp()::text || '4'), 'cash.view_reports',               'cash', 'Consulter le rapport journalier des caisses et l''historique importé')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id" || p."id"), r."id", p."id"
FROM "Role" r
JOIN "Permission" p ON
     (p."key" = 'cash.count' AND r."name" IN ('ADMIN', 'MANAGER', 'GERANT'))
  OR (p."key" IN ('cash.view_expected_before_count', 'cash.validate', 'cash.view_reports') AND r."name" IN ('ADMIN', 'MANAGER'))
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
