-- CreateEnum
CREATE TYPE "TaskKind" AS ENUM ('GENERAL', 'CLEANING');

-- CreateEnum
CREATE TYPE "TaskFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY');

-- AlterTable
ALTER TABLE "HotelSettings" ADD COLUMN     "cleaningRoleId" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "bookingId" TEXT,
ADD COLUMN     "kind" "TaskKind" NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "occurrenceDate" DATE,
ADD COLUMN     "templateId" TEXT;

-- CreateTable
CREATE TABLE "TaskTemplate" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "priority" "TaskPriority" NOT NULL DEFAULT 'NORMAL',
    "frequency" "TaskFrequency" NOT NULL,
    "weekdays" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "monthDay" INTEGER,
    "dueTime" TEXT,
    "checklist" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "assigneeId" TEXT,
    "assignedRoleId" TEXT,
    "roomId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "startsOn" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TaskTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskChecklistItem" (
    "id" TEXT NOT NULL,
    "taskId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,

    CONSTRAINT "TaskChecklistItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TaskChecklistItem_taskId_position_key" ON "TaskChecklistItem"("taskId", "position");

-- CreateIndex
CREATE INDEX "Task_roomId_kind_status_idx" ON "Task"("roomId", "kind", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Task_templateId_occurrenceDate_key" ON "Task"("templateId", "occurrenceDate");

-- AddForeignKey
ALTER TABLE "HotelSettings" ADD CONSTRAINT "HotelSettings_cleaningRoleId_fkey" FOREIGN KEY ("cleaningRoleId") REFERENCES "Role"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_assignedRoleId_fkey" FOREIGN KEY ("assignedRoleId") REFERENCES "Role"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTemplate" ADD CONSTRAINT "TaskTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskChecklistItem" ADD CONSTRAINT "TaskChecklistItem_doneById_fkey" FOREIGN KEY ("doneById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "TaskTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- L'équipe de ménage du seed reçoit les tâches créées au départ. Réglable ensuite dans Paramètres.
INSERT INTO "HotelSettings" ("id", "defaultTaxRate", "updatedAt", "cleaningRoleId")
SELECT 'default', 0, CURRENT_TIMESTAMP, r."id" FROM "Role" r WHERE r."name" = 'HOUSEKEEPING'
ON CONFLICT ("id") DO UPDATE SET "cleaningRoleId" = EXCLUDED."cleaningRoleId";

-- Permissions. Idempotent : le seed (prisma/seedPermissions.ts) déclare les mêmes.
INSERT INTO "Permission" ("id", "key", "domain", "description") VALUES
  (md5(random()::text || clock_timestamp()::text || '1'), 'rooms.update_cleaning', 'rooms', 'Indiquer qu''une chambre est propre ou à nettoyer'),
  (md5(random()::text || clock_timestamp()::text || '2'), 'tasks.manage_templates', 'tasks', 'Gérer les tâches récurrentes')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "RolePermission" ("id", "roleId", "permissionId")
SELECT md5(random()::text || clock_timestamp()::text || r."id" || p."id"), r."id", p."id"
FROM "Role" r
CROSS JOIN "Permission" p
WHERE (p."key" = 'rooms.update_cleaning' AND r."name" IN ('ADMIN', 'MANAGER', 'GERANT', 'HOUSEKEEPING'))
   OR (p."key" = 'tasks.manage_templates' AND r."name" IN ('ADMIN', 'MANAGER'))
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
