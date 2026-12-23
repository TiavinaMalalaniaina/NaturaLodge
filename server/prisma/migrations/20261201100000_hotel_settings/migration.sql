-- Réglages de l'hôtel (ligne unique "default") : taux de TVA par défaut de la facture de séjour,
-- désormais créée avec la réservation. 0 % jusqu'à ce qu'un ADMIN le règle (écran Réglages).
CREATE TABLE "HotelSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "defaultTaxRate" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HotelSettings_pkey" PRIMARY KEY ("id")
);

INSERT INTO "HotelSettings" ("id", "defaultTaxRate", "updatedAt") VALUES ('default', 0, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- Permission settings.manage (ADMIN). Idempotent : le seed (prisma/seedPermissions.ts) déclare la même.
INSERT INTO "Permission" ("id", "key", "domain", "description")
VALUES (md5(random()::text || clock_timestamp()::text), 'settings.manage', 'settings', 'Modifier les réglages de l''hôtel (taux de TVA par défaut des factures)')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id"), r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r."name" IN ('ADMIN') AND p."key" = 'settings.manage'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
