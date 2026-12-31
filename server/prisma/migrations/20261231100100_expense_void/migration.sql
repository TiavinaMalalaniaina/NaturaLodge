ALTER TABLE "Expense"
  ADD COLUMN "voidedAt"   TIMESTAMP(3),
  ADD COLUMN "voidedById" TEXT,
  ADD COLUMN "voidReason" TEXT;

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_voidedById_fkey"
  FOREIGN KEY ("voidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Dépenses annulées à la main en base avant cette fonction : écriture inverse MANUAL liée à la
-- dépense, description préfixée par « [ANNULÉE] ». Leur écriture inverse existe déjà.
UPDATE "Expense" e
SET "voidedAt"    = j."date",
    "voidReason"  = 'Annulée en base de données',
    "description" = regexp_replace(e."description", '^\[ANNULÉE\] ', '')
FROM "JournalEntry" j
WHERE j."relatedExpenseId" = e."id"
  AND j."source" = 'MANUAL'
  AND e."description" LIKE '[ANNULÉE] %';

-- Idempotent : le seed (prisma/seedPermissions.ts) déclare la même permission.
INSERT INTO "Permission" ("id", "key", "domain", "description")
VALUES (md5(random()::text || clock_timestamp()::text), 'expenses.void', 'expenses', 'Annuler une dépense enregistrée (écriture inverse, motif obligatoire)')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id"), r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r."name" IN ('ADMIN', 'MANAGER') AND p."key" = 'expenses.void'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
