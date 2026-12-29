-- Dernière utilisation de l'application, distincte de la dernière connexion par mot de passe.
ALTER TABLE "User" ADD COLUMN "lastActiveAt" TIMESTAMP(3);
UPDATE "User" SET "lastActiveAt" = "lastLogin";
