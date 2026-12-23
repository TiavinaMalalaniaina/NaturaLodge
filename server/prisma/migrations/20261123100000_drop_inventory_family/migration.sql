-- Inventaire : suppression de la famille des catégories (équipements / linge et vaisselle /
-- consommables). Elle ne servait qu'à un filtre et faisait doublon avec les catégories.
ALTER TABLE "InventoryCategory" DROP COLUMN "family";

DROP TYPE "InventoryFamily";
