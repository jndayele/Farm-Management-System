-- CreateEnum
CREATE TYPE "health_record_type" AS ENUM ('VACCINATION', 'TREATMENT', 'CHECKUP', 'OTHER');

-- CreateEnum
CREATE TYPE "health_record_status" AS ENUM ('SCHEDULED', 'COMPLETED', 'SKIPPED');

-- CreateTable
CREATE TABLE "vaccination_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "livestock_type" "livestock_type" NOT NULL,
    "description" TEXT,
    "is_sample" BOOLEAN NOT NULL DEFAULT true,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "vaccination_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vaccination_template_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "template_id" UUID NOT NULL,
    "vaccine_name" TEXT NOT NULL,
    "age_in_days" INTEGER NOT NULL,
    "description" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "vaccination_template_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "health_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "animal_batch_id" UUID NOT NULL,
    "animal_id" UUID,
    "type" "health_record_type" NOT NULL,
    "status" "health_record_status" NOT NULL DEFAULT 'COMPLETED',
    "title" TEXT NOT NULL,
    "scheduled_date" DATE,
    "administered_date" DATE,
    "template_item_id" UUID,
    "inventory_item_id" UUID,
    "stock_movement_id" UUID,
    "dosage" TEXT,
    "symptoms" TEXT,
    "diagnosis" TEXT,
    "vet_name" TEXT,
    "notes" TEXT,
    "administered_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "health_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "withdrawal_records" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "animal_batch_id" UUID NOT NULL,
    "animal_id" UUID,
    "health_record_id" UUID NOT NULL,
    "inventory_item_id" UUID,
    "start_date" DATE NOT NULL,
    "withdrawal_days" INTEGER NOT NULL,
    "end_date" DATE NOT NULL,
    "voided_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "withdrawal_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vaccination_templates_farm_id_livestock_type_deleted_at_idx" ON "vaccination_templates"("farm_id", "livestock_type", "deleted_at");

-- CreateIndex
CREATE UNIQUE INDEX "vaccination_templates_farm_id_id_key" ON "vaccination_templates"("farm_id", "id");

-- CreateIndex
CREATE INDEX "vaccination_template_items_farm_id_template_id_sort_order_idx" ON "vaccination_template_items"("farm_id", "template_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "vaccination_template_items_farm_id_id_key" ON "vaccination_template_items"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "health_records_stock_movement_id_key" ON "health_records"("stock_movement_id");

-- CreateIndex
CREATE INDEX "health_records_farm_id_status_scheduled_date_idx" ON "health_records"("farm_id", "status", "scheduled_date");

-- CreateIndex
CREATE INDEX "health_records_farm_id_animal_batch_id_deleted_at_idx" ON "health_records"("farm_id", "animal_batch_id", "deleted_at");

-- CreateIndex
CREATE INDEX "health_records_farm_id_type_administered_date_idx" ON "health_records"("farm_id", "type", "administered_date");

-- CreateIndex
CREATE INDEX "health_records_farm_id_animal_id_idx" ON "health_records"("farm_id", "animal_id");

-- CreateIndex
CREATE INDEX "health_records_farm_id_template_item_id_idx" ON "health_records"("farm_id", "template_item_id");

-- CreateIndex
CREATE INDEX "health_records_farm_id_inventory_item_id_idx" ON "health_records"("farm_id", "inventory_item_id");

-- CreateIndex
CREATE INDEX "health_records_farm_id_administered_by_id_idx" ON "health_records"("farm_id", "administered_by_id");

-- CreateIndex
CREATE INDEX "health_records_farm_id_created_by_id_idx" ON "health_records"("farm_id", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "health_records_farm_id_id_key" ON "health_records"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "health_records_farm_id_stock_movement_id_key" ON "health_records"("farm_id", "stock_movement_id");

-- CreateIndex
CREATE UNIQUE INDEX "withdrawal_records_health_record_id_key" ON "withdrawal_records"("health_record_id");

-- CreateIndex
CREATE INDEX "withdrawal_records_farm_id_animal_batch_id_end_date_idx" ON "withdrawal_records"("farm_id", "animal_batch_id", "end_date");

-- CreateIndex
CREATE INDEX "withdrawal_records_farm_id_animal_id_idx" ON "withdrawal_records"("farm_id", "animal_id");

-- CreateIndex
CREATE INDEX "withdrawal_records_farm_id_inventory_item_id_idx" ON "withdrawal_records"("farm_id", "inventory_item_id");

-- CreateIndex
CREATE UNIQUE INDEX "withdrawal_records_farm_id_id_key" ON "withdrawal_records"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "withdrawal_records_farm_id_health_record_id_key" ON "withdrawal_records"("farm_id", "health_record_id");

-- AddForeignKey
ALTER TABLE "vaccination_templates" ADD CONSTRAINT "vaccination_templates_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_template_items" ADD CONSTRAINT "vaccination_template_items_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vaccination_template_items" ADD CONSTRAINT "vaccination_template_items_farm_id_template_id_fkey" FOREIGN KEY ("farm_id", "template_id") REFERENCES "vaccination_templates"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_animal_id_fkey" FOREIGN KEY ("farm_id", "animal_id") REFERENCES "animals"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_template_item_id_fkey" FOREIGN KEY ("farm_id", "template_item_id") REFERENCES "vaccination_template_items"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_inventory_item_id_fkey" FOREIGN KEY ("farm_id", "inventory_item_id") REFERENCES "inventory_items"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_stock_movement_id_fkey" FOREIGN KEY ("farm_id", "stock_movement_id") REFERENCES "stock_movements"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_administered_by_id_fkey" FOREIGN KEY ("farm_id", "administered_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "health_records" ADD CONSTRAINT "health_records_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_records_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_records_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_records_farm_id_animal_id_fkey" FOREIGN KEY ("farm_id", "animal_id") REFERENCES "animals"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_records_farm_id_health_record_id_fkey" FOREIGN KEY ("farm_id", "health_record_id") REFERENCES "health_records"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_records_farm_id_inventory_item_id_fkey" FOREIGN KEY ("farm_id", "inventory_item_id") REFERENCES "inventory_items"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Custom constraints, partial unique indexes, and triggers

-- Partial unique index: case-insensitive active vaccination template name per farm
CREATE UNIQUE INDEX "uq_vaccination_templates_farm_name"
  ON "vaccination_templates" ("farm_id", lower("name"))
  WHERE "deleted_at" IS NULL;

-- vaccination_template_items CHECK and unique index
ALTER TABLE "vaccination_template_items"
  ADD CONSTRAINT "chk_vaccination_template_items_age"
  CHECK ("age_in_days" >= 0);

CREATE UNIQUE INDEX "uq_vaccination_template_items_unique"
  ON "vaccination_template_items" ("template_id", "age_in_days", lower("vaccine_name"));

-- health_records CHECK constraints
ALTER TABLE "health_records"
  ADD CONSTRAINT "chk_health_records_completed"
  CHECK ("status" <> 'COMPLETED' OR "administered_date" IS NOT NULL);

ALTER TABLE "health_records"
  ADD CONSTRAINT "chk_health_records_scheduled"
  CHECK ("status" <> 'SCHEDULED' OR "scheduled_date" IS NOT NULL);

-- withdrawal_records CHECK constraint
ALTER TABLE "withdrawal_records"
  ADD CONSTRAINT "chk_withdrawal_records_days"
  CHECK ("withdrawal_days" >= 0 AND "end_date" >= "start_date");

-- Trigger ensuring HealthRecord.animal_id belongs to the same animal_batch_id
CREATE OR REPLACE FUNCTION check_health_record_animal_batch()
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

CREATE TRIGGER trg_health_records_check_animal_batch
  BEFORE INSERT OR UPDATE ON "health_records"
  FOR EACH ROW
  EXECUTE FUNCTION check_health_record_animal_batch();
