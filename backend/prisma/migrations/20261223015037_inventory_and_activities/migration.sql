-- CreateEnum
CREATE TYPE "inventory_category" AS ENUM ('FEED', 'FERTILISER', 'SEED', 'PESTICIDE', 'DRUG', 'VACCINE', 'OTHER');

-- CreateEnum
CREATE TYPE "stock_movement_type" AS ENUM ('STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT', 'REVERSAL');

-- CreateEnum
CREATE TYPE "activity_type" AS ENUM ('PLANTING', 'INPUT_APPLICATION', 'IRRIGATION', 'WEEDING', 'PEST_CONTROL', 'HARVEST', 'FEEDING', 'MORTALITY', 'OTHER');

-- CreateTable
CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "category" "inventory_category" NOT NULL,
    "unit" "measure_unit" NOT NULL,
    "sku" TEXT,
    "current_quantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "average_cost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "reorder_level" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "expiry_date" DATE,
    "withdrawal_days" INTEGER,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "inventory_item_id" UUID NOT NULL,
    "type" "stock_movement_type" NOT NULL,
    "quantity_delta" DECIMAL(12,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "total_cost" DECIMAL(14,2) NOT NULL,
    "balance_after" DECIMAL(12,3) NOT NULL,
    "average_cost_after" DECIMAL(14,4) NOT NULL,
    "crop_cycle_id" UUID,
    "animal_batch_id" UUID,
    "reversal_of_id" UUID,
    "supplier" TEXT,
    "expiry_date" DATE,
    "reason" TEXT,
    "performed_by_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "activities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "type" "activity_type" NOT NULL,
    "activity_date" DATE NOT NULL,
    "crop_cycle_id" UUID,
    "animal_batch_id" UUID,
    "animal_id" UUID,
    "inventory_item_id" UUID,
    "quantity" DECIMAL(12,3),
    "unit" "measure_unit",
    "stock_movement_id" UUID,
    "notes" TEXT,
    "performed_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inventory_items_farm_id_category_deleted_at_idx" ON "inventory_items"("farm_id", "category", "deleted_at");

-- CreateIndex
CREATE INDEX "inventory_items_farm_id_is_active_deleted_at_idx" ON "inventory_items"("farm_id", "is_active", "deleted_at");

-- CreateIndex
CREATE INDEX "inventory_items_farm_id_expiry_date_idx" ON "inventory_items"("farm_id", "expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_items_farm_id_id_key" ON "inventory_items"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_reversal_of_id_key" ON "stock_movements"("reversal_of_id");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_inventory_item_id_occurred_at_idx" ON "stock_movements"("farm_id", "inventory_item_id", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_crop_cycle_id_idx" ON "stock_movements"("farm_id", "crop_cycle_id");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_animal_batch_id_idx" ON "stock_movements"("farm_id", "animal_batch_id");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_type_occurred_at_idx" ON "stock_movements"("farm_id", "type", "occurred_at");

-- CreateIndex
CREATE INDEX "stock_movements_farm_id_performed_by_id_idx" ON "stock_movements"("farm_id", "performed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_farm_id_id_key" ON "stock_movements"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_movements_farm_id_reversal_of_id_key" ON "stock_movements"("farm_id", "reversal_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "activities_stock_movement_id_key" ON "activities"("stock_movement_id");

-- CreateIndex
CREATE INDEX "activities_farm_id_crop_cycle_id_activity_date_idx" ON "activities"("farm_id", "crop_cycle_id", "activity_date");

-- CreateIndex
CREATE INDEX "activities_farm_id_animal_batch_id_activity_date_idx" ON "activities"("farm_id", "animal_batch_id", "activity_date");

-- CreateIndex
CREATE INDEX "activities_farm_id_type_activity_date_idx" ON "activities"("farm_id", "type", "activity_date");

-- CreateIndex
CREATE INDEX "activities_farm_id_performed_by_id_activity_date_idx" ON "activities"("farm_id", "performed_by_id", "activity_date");

-- CreateIndex
CREATE INDEX "activities_farm_id_animal_id_idx" ON "activities"("farm_id", "animal_id");

-- CreateIndex
CREATE INDEX "activities_farm_id_inventory_item_id_idx" ON "activities"("farm_id", "inventory_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "activities_farm_id_id_key" ON "activities"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "activities_farm_id_stock_movement_id_key" ON "activities"("farm_id", "stock_movement_id");

-- AddForeignKey
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_inventory_item_id_fkey" FOREIGN KEY ("farm_id", "inventory_item_id") REFERENCES "inventory_items"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_crop_cycle_id_fkey" FOREIGN KEY ("farm_id", "crop_cycle_id") REFERENCES "crop_cycles"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_reversal_of_id_fkey" FOREIGN KEY ("farm_id", "reversal_of_id") REFERENCES "stock_movements"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_farm_id_performed_by_id_fkey" FOREIGN KEY ("farm_id", "performed_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_crop_cycle_id_fkey" FOREIGN KEY ("farm_id", "crop_cycle_id") REFERENCES "crop_cycles"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_animal_id_fkey" FOREIGN KEY ("farm_id", "animal_id") REFERENCES "animals"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_inventory_item_id_fkey" FOREIGN KEY ("farm_id", "inventory_item_id") REFERENCES "inventory_items"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_stock_movement_id_fkey" FOREIGN KEY ("farm_id", "stock_movement_id") REFERENCES "stock_movements"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "activities" ADD CONSTRAINT "activities_farm_id_performed_by_id_fkey" FOREIGN KEY ("farm_id", "performed_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Custom constraints, partial unique indexes, and triggers

-- inventory_items CHECK constraints
ALTER TABLE "inventory_items"
  ADD CONSTRAINT "chk_inventory_items_quantity"
  CHECK ("current_quantity" >= 0);

ALTER TABLE "inventory_items"
  ADD CONSTRAINT "chk_inventory_items_avg_cost"
  CHECK ("average_cost" >= 0);

ALTER TABLE "inventory_items"
  ADD CONSTRAINT "chk_inventory_items_reorder"
  CHECK ("reorder_level" >= 0);

ALTER TABLE "inventory_items"
  ADD CONSTRAINT "chk_inventory_items_withdrawal"
  CHECK ("withdrawal_days" IS NULL OR "withdrawal_days" >= 0);

-- Partial unique index: case-insensitive active inventory item name per farm
CREATE UNIQUE INDEX "uq_inventory_items_farm_name"
  ON "inventory_items" ("farm_id", lower("name"))
  WHERE "deleted_at" IS NULL;

-- stock_movements CHECK constraints
ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_delta"
  CHECK ("quantity_delta" <> 0);

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_costs"
  CHECK (
    "unit_cost" >= 0
    AND "total_cost" >= 0
    AND "balance_after" >= 0
    AND "average_cost_after" >= 0
  );

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_one_target"
  CHECK (NOT ("crop_cycle_id" IS NOT NULL AND "animal_batch_id" IS NOT NULL));

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_reversal"
  CHECK (("type" = 'REVERSAL') = ("reversal_of_id" IS NOT NULL));

ALTER TABLE "stock_movements"
  ADD CONSTRAINT "chk_stock_movements_direction"
  CHECK (
    ("type" = 'STOCK_IN' AND "quantity_delta" > 0)
    OR ("type" = 'STOCK_OUT' AND "quantity_delta" < 0)
    OR "type" IN ('ADJUSTMENT', 'REVERSAL')
  );

-- Append-only triggers on stock_movements (reuses prevent_modification() from foundation)
CREATE TRIGGER trg_stock_movements_no_update
  BEFORE UPDATE ON "stock_movements"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_stock_movements_no_delete
  BEFORE DELETE ON "stock_movements"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

-- activities CHECK constraints
ALTER TABLE "activities"
  ADD CONSTRAINT "chk_activities_one_target"
  CHECK (NOT ("crop_cycle_id" IS NOT NULL AND "animal_batch_id" IS NOT NULL));

ALTER TABLE "activities"
  ADD CONSTRAINT "chk_activities_quantity"
  CHECK ("quantity" IS NULL OR "quantity" >= 0);

-- Trigger ensuring Activity.animal_id requires animal_batch_id and belongs to the same batch
CREATE OR REPLACE FUNCTION check_activity_animal_batch()
RETURNS TRIGGER AS $$
DECLARE
  v_batch_id UUID;
BEGIN
  IF NEW.animal_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.animal_batch_id IS NULL THEN
    RAISE EXCEPTION 'animal_batch_id must be set when animal_id is provided';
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

CREATE TRIGGER trg_activities_check_animal_batch
  BEFORE INSERT OR UPDATE ON "activities"
  FOR EACH ROW
  EXECUTE FUNCTION check_activity_animal_batch();
