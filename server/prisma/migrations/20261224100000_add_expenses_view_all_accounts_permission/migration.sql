-- Sans expenses.view_all_accounts, un rôle ne voit que les dépenses payées depuis les comptes de
-- trésorerie qui lui sont visibles (RoleLedgerAccount). Accordée par défaut à ADMIN et MANAGER.
-- Idempotent : le seed (prisma/seedPermissions.ts) déclare la même permission.
INSERT INTO "Permission" ("id", "key", "domain", "description")
VALUES (md5(random()::text || clock_timestamp()::text), 'expenses.view_all_accounts', 'expenses', 'Voir les dépenses payées depuis toutes les trésoreries, y compris celles qui ne sont pas visibles pour le rôle')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id"), r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE r."name" IN ('ADMIN', 'MANAGER') AND p."key" = 'expenses.view_all_accounts'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
