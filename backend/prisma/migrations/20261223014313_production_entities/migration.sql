-- CreateEnum
CREATE TYPE "crop_cycle_status" AS ENUM ('PLANNED', 'GROWING', 'HARVESTED', 'CLOSED');

-- CreateEnum
CREATE TYPE "livestock_type" AS ENUM ('BROILER', 'LAYER', 'CATTLE', 'GOAT', 'SHEEP', 'PIG', 'OTHER');

-- CreateEnum
CREATE TYPE "batch_status" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "animal_sex" AS ENUM ('MALE', 'FEMALE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "animal_status" AS ENUM ('ACTIVE', 'SOLD', 'DEAD', 'CULLED');

-- CreateEnum
CREATE TYPE "product_type" AS ENUM ('CROP_PRODUCE', 'EGGS', 'MILK', 'MEAT', 'LIVE_ANIMALS', 'OTHER');

-- CreateEnum
CREATE TYPE "measure_unit" AS ENUM ('KG', 'G', 'BAG', 'LITRE', 'CRATE', 'PIECE');

-- CreateTable
CREATE TABLE "crop_cycles" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "farm_unit_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "crop_name" TEXT NOT NULL,
    "variety" TEXT,
    "status" "crop_cycle_status" NOT NULL DEFAULT 'PLANNED',
    "planting_date" DATE,
    "expected_harvest_date" DATE,
    "harvested_at" DATE,
    "closed_at" TIMESTAMPTZ(6),
    "area_planted" DECIMAL(10,2),
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "crop_cycles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animal_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "farm_unit_id" UUID,
    "name" TEXT NOT NULL,
    "livestock_type" "livestock_type" NOT NULL,
    "breed" TEXT,
    "initial_count" INTEGER NOT NULL,
    "current_count" INTEGER NOT NULL,
    "start_date" DATE NOT NULL,
    "source" TEXT,
    "track_individuals" BOOLEAN NOT NULL DEFAULT false,
    "status" "batch_status" NOT NULL DEFAULT 'ACTIVE',
    "closed_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "animal_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "animals" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "animal_batch_id" UUID NOT NULL,
    "tag_number" TEXT NOT NULL,
    "name" TEXT,
    "sex" "animal_sex" NOT NULL DEFAULT 'UNKNOWN',
    "birth_date" DATE,
    "status" "animal_status" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "animals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "animal_batch_id" UUID NOT NULL,
    "animal_id" UUID,
    "product_type" "product_type" NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "measure_unit" NOT NULL,
    "production_date" DATE NOT NULL,
    "notes" TEXT,
    "recorded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "production_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crop_cycles_farm_id_status_deleted_at_idx" ON "crop_cycles"("farm_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "crop_cycles_farm_id_farm_unit_id_idx" ON "crop_cycles"("farm_id", "farm_unit_id");

-- CreateIndex
CREATE INDEX "crop_cycles_farm_id_expected_harvest_date_idx" ON "crop_cycles"("farm_id", "expected_harvest_date");

-- CreateIndex
CREATE INDEX "crop_cycles_farm_id_created_by_id_idx" ON "crop_cycles"("farm_id", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "crop_cycles_farm_id_id_key" ON "crop_cycles"("farm_id", "id");

-- CreateIndex
CREATE INDEX "animal_batches_farm_id_status_deleted_at_idx" ON "animal_batches"("farm_id", "status", "deleted_at");

-- CreateIndex
CREATE INDEX "animal_batches_farm_id_livestock_type_idx" ON "animal_batches"("farm_id", "livestock_type");

-- CreateIndex
CREATE INDEX "animal_batches_farm_id_farm_unit_id_idx" ON "animal_batches"("farm_id", "farm_unit_id");

-- CreateIndex
CREATE INDEX "animal_batches_farm_id_created_by_id_idx" ON "animal_batches"("farm_id", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "animal_batches_farm_id_id_key" ON "animal_batches"("farm_id", "id");

-- CreateIndex
CREATE INDEX "animals_farm_id_animal_batch_id_status_idx" ON "animals"("farm_id", "animal_batch_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "animals_farm_id_id_key" ON "animals"("farm_id", "id");

-- CreateIndex
CREATE INDEX "production_farm_id_animal_batch_id_production_date_idx" ON "production"("farm_id", "animal_batch_id", "production_date");

-- CreateIndex
CREATE INDEX "production_farm_id_product_type_production_date_idx" ON "production"("farm_id", "product_type", "production_date");

-- CreateIndex
CREATE INDEX "production_farm_id_animal_id_idx" ON "production"("farm_id", "animal_id");

-- CreateIndex
CREATE INDEX "production_farm_id_recorded_by_id_idx" ON "production"("farm_id", "recorded_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_farm_id_id_key" ON "production"("farm_id", "id");

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_farm_id_farm_unit_id_fkey" FOREIGN KEY ("farm_id", "farm_unit_id") REFERENCES "farm_units"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crop_cycles" ADD CONSTRAINT "crop_cycles_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_batches" ADD CONSTRAINT "animal_batches_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_batches" ADD CONSTRAINT "animal_batches_farm_id_farm_unit_id_fkey" FOREIGN KEY ("farm_id", "farm_unit_id") REFERENCES "farm_units"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animal_batches" ADD CONSTRAINT "animal_batches_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animals" ADD CONSTRAINT "animals_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "animals" ADD CONSTRAINT "animals_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production" ADD CONSTRAINT "production_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production" ADD CONSTRAINT "production_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production" ADD CONSTRAINT "production_farm_id_animal_id_fkey" FOREIGN KEY ("farm_id", "animal_id") REFERENCES "animals"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production" ADD CONSTRAINT "production_farm_id_recorded_by_id_fkey" FOREIGN KEY ("farm_id", "recorded_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Custom constraints, partial unique indexes, and triggers

-- CHECK constraints
ALTER TABLE "crop_cycles"
  ADD CONSTRAINT "chk_crop_cycles_dates"
  CHECK ("expected_harvest_date" IS NULL OR "planting_date" IS NULL OR "expected_harvest_date" >= "planting_date");

ALTER TABLE "crop_cycles"
  ADD CONSTRAINT "chk_crop_cycles_area"
  CHECK ("area_planted" IS NULL OR "area_planted" > 0);

ALTER TABLE "animal_batches"
  ADD CONSTRAINT "chk_animal_batches_counts"
  CHECK ("initial_count" > 0 AND "current_count" >= 0);

ALTER TABLE "animal_batches"
  ADD CONSTRAINT "chk_animal_batches_poultry_untracked"
  CHECK (NOT ("livestock_type" IN ('BROILER', 'LAYER') AND "track_individuals"));

ALTER TABLE "production"
  ADD CONSTRAINT "chk_production_quantity"
  CHECK ("quantity" > 0);

-- Partial unique index: case-insensitive active animal tag per farm
CREATE UNIQUE INDEX "uq_animals_farm_tag"
  ON "animals" ("farm_id", lower("tag_number"))
  WHERE "deleted_at" IS NULL;

-- Trigger ensuring Production.animal_id belongs to the same animal_batch_id (within the same farm)
CREATE OR REPLACE FUNCTION check_production_animal_batch()
RETURNS TRIGGER AS $$
DECLARE
  v_batch_id UUID;
BEGIN
  IF NEW.animal_id IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT "animal_batch_id"
    INTO v_batch_id
    FROM "animals"
   WHERE "id" = NEW.animal_id
     AND "farm_id" = NEW.farm_id;

  IF v_batch_id IS NOT NULL AND v_batch_id <> NEW.animal_batch_id THEN
    RAISE EXCEPTION 'Animal % does not belong to animal batch %', NEW.animal_id, NEW.animal_batch_id;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_production_check_animal_batch
  BEFORE INSERT OR UPDATE ON "production"
  FOR EACH ROW
  EXECUTE FUNCTION check_production_animal_batch();
