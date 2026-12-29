-- Version des jetons d'un compte : l'augmenter invalide toutes ses sessions ouvertes.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;

-- Le journal d'audit ne masquait que le premier niveau du corps des requêtes : les nouveaux mots de
-- passe envoyés à /auth/reset-password ({ body: { token, password } }) y étaient lisibles. On les retire.
UPDATE "AuditLog"
SET "body" = ("body" #- '{body,password}') #- '{body,token}'
WHERE "path" LIKE '/api/auth/reset-password%'
  AND jsonb_typeof("body") = 'object'
  AND jsonb_typeof("body" -> 'body') = 'object';
