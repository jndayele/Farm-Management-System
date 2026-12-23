-- CreateEnum
CREATE TYPE "task_type" AS ENUM ('GENERAL', 'VACCINATION', 'HARVEST');

-- CreateEnum
CREATE TYPE "task_status" AS ENUM ('PENDING', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "task_priority" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "alert_type" AS ENUM ('VACCINATION_DUE', 'HARVEST_DUE', 'LOW_STOCK', 'NEAR_EXPIRY', 'TASK_OVERDUE', 'TASK_ASSIGNED');

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "type" "task_type" NOT NULL DEFAULT 'GENERAL',
    "status" "task_status" NOT NULL DEFAULT 'PENDING',
    "priority" "task_priority" NOT NULL DEFAULT 'MEDIUM',
    "due_date" DATE NOT NULL,
    "assigned_to_id" UUID,
    "crop_cycle_id" UUID,
    "animal_batch_id" UUID,
    "health_record_id" UUID,
    "completed_at" TIMESTAMPTZ(6),
    "completed_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,
    "deleted_at" TIMESTAMPTZ(6),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "alert_type" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" TEXT,
    "entity_id" UUID,
    "dedupe_key" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ(6),
    "email_sent_at" TIMESTAMPTZ(6),
    "email_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tasks_health_record_id_key" ON "tasks"("health_record_id");

-- CreateIndex
CREATE INDEX "tasks_farm_id_status_due_date_idx" ON "tasks"("farm_id", "status", "due_date");

-- CreateIndex
CREATE INDEX "tasks_farm_id_assigned_to_id_status_idx" ON "tasks"("farm_id", "assigned_to_id", "status");

-- CreateIndex
CREATE INDEX "tasks_farm_id_crop_cycle_id_idx" ON "tasks"("farm_id", "crop_cycle_id");

-- CreateIndex
CREATE INDEX "tasks_farm_id_animal_batch_id_idx" ON "tasks"("farm_id", "animal_batch_id");

-- CreateIndex
CREATE INDEX "tasks_farm_id_created_by_id_idx" ON "tasks"("farm_id", "created_by_id");

-- CreateIndex
CREATE INDEX "tasks_farm_id_completed_by_id_idx" ON "tasks"("farm_id", "completed_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_farm_id_id_key" ON "tasks"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_farm_id_health_record_id_key" ON "tasks"("farm_id", "health_record_id");

-- CreateIndex
CREATE INDEX "alerts_farm_id_user_id_read_at_created_at_idx" ON "alerts"("farm_id", "user_id", "read_at", "created_at");

-- CreateIndex
CREATE INDEX "alerts_farm_id_type_created_at_idx" ON "alerts"("farm_id", "type", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_farm_id_id_key" ON "alerts"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "alerts_user_id_dedupe_key_key" ON "alerts"("user_id", "dedupe_key");

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_assigned_to_id_fkey" FOREIGN KEY ("farm_id", "assigned_to_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_completed_by_id_fkey" FOREIGN KEY ("farm_id", "completed_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_crop_cycle_id_fkey" FOREIGN KEY ("farm_id", "crop_cycle_id") REFERENCES "crop_cycles"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_farm_id_health_record_id_fkey" FOREIGN KEY ("farm_id", "health_record_id") REFERENCES "health_records"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_farm_id_user_id_fkey" FOREIGN KEY ("farm_id", "user_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Custom constraints

-- tasks CHECK constraints
ALTER TABLE "tasks"
  ADD CONSTRAINT "chk_tasks_completed"
  CHECK (("status" = 'DONE') = ("completed_at" IS NOT NULL));

ALTER TABLE "tasks"
  ADD CONSTRAINT "chk_tasks_completed_by"
  CHECK ("completed_by_id" IS NULL OR "completed_at" IS NOT NULL);

ALTER TABLE "tasks"
  ADD CONSTRAINT "chk_tasks_one_target"
  CHECK (NOT ("crop_cycle_id" IS NOT NULL AND "animal_batch_id" IS NOT NULL));

-- alerts CHECK constraint
ALTER TABLE "alerts"
  ADD CONSTRAINT "chk_alerts_dedupe_not_empty"
  CHECK (char_length("dedupe_key") > 0);
