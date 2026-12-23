-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "expense_date" DATE NOT NULL,
    "payee" TEXT,
    "notes" TEXT,
    "reversal_of_id" UUID,
    "reversal_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "expense_id" UUID NOT NULL,
    "crop_cycle_id" UUID,
    "animal_batch_id" UUID,
    "amount" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "farm_id" UUID NOT NULL,
    "product_type" "product_type" NOT NULL,
    "description" TEXT,
    "crop_cycle_id" UUID,
    "animal_batch_id" UUID,
    "animal_id" UUID,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unit" "measure_unit" NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "total_amount" DECIMAL(14,2) NOT NULL,
    "buyer_name" TEXT,
    "buyer_phone" TEXT,
    "sale_date" DATE NOT NULL,
    "notes" TEXT,
    "withdrawal_override_reason" TEXT,
    "withdrawal_overridden_by_id" UUID,
    "reversal_of_id" UUID,
    "reversal_reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_farm_id_id_key" ON "expense_categories"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_farm_id_name_key" ON "expense_categories"("farm_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_reversal_of_id_key" ON "expenses"("reversal_of_id");

-- CreateIndex
CREATE INDEX "expenses_farm_id_expense_date_idx" ON "expenses"("farm_id", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_farm_id_category_id_expense_date_idx" ON "expenses"("farm_id", "category_id", "expense_date");

-- CreateIndex
CREATE INDEX "expenses_farm_id_created_by_id_idx" ON "expenses"("farm_id", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_farm_id_id_key" ON "expenses"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_farm_id_reversal_of_id_key" ON "expenses"("farm_id", "reversal_of_id");

-- CreateIndex
CREATE INDEX "expense_allocations_farm_id_expense_id_idx" ON "expense_allocations"("farm_id", "expense_id");

-- CreateIndex
CREATE INDEX "expense_allocations_farm_id_crop_cycle_id_idx" ON "expense_allocations"("farm_id", "crop_cycle_id");

-- CreateIndex
CREATE INDEX "expense_allocations_farm_id_animal_batch_id_idx" ON "expense_allocations"("farm_id", "animal_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "expense_allocations_farm_id_id_key" ON "expense_allocations"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_reversal_of_id_key" ON "sales"("reversal_of_id");

-- CreateIndex
CREATE INDEX "sales_farm_id_sale_date_idx" ON "sales"("farm_id", "sale_date");

-- CreateIndex
CREATE INDEX "sales_farm_id_crop_cycle_id_idx" ON "sales"("farm_id", "crop_cycle_id");

-- CreateIndex
CREATE INDEX "sales_farm_id_animal_batch_id_idx" ON "sales"("farm_id", "animal_batch_id");

-- CreateIndex
CREATE INDEX "sales_farm_id_product_type_sale_date_idx" ON "sales"("farm_id", "product_type", "sale_date");

-- CreateIndex
CREATE INDEX "sales_farm_id_animal_id_idx" ON "sales"("farm_id", "animal_id");

-- CreateIndex
CREATE INDEX "sales_farm_id_withdrawal_overridden_by_id_idx" ON "sales"("farm_id", "withdrawal_overridden_by_id");

-- CreateIndex
CREATE INDEX "sales_farm_id_created_by_id_idx" ON "sales"("farm_id", "created_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_farm_id_id_key" ON "sales"("farm_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sales_farm_id_reversal_of_id_key" ON "sales"("farm_id", "reversal_of_id");

-- AddForeignKey
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_farm_id_category_id_fkey" FOREIGN KEY ("farm_id", "category_id") REFERENCES "expense_categories"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_farm_id_reversal_of_id_fkey" FOREIGN KEY ("farm_id", "reversal_of_id") REFERENCES "expenses"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocations" ADD CONSTRAINT "expense_allocations_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocations" ADD CONSTRAINT "expense_allocations_farm_id_expense_id_fkey" FOREIGN KEY ("farm_id", "expense_id") REFERENCES "expenses"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocations" ADD CONSTRAINT "expense_allocations_farm_id_crop_cycle_id_fkey" FOREIGN KEY ("farm_id", "crop_cycle_id") REFERENCES "crop_cycles"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_allocations" ADD CONSTRAINT "expense_allocations_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_crop_cycle_id_fkey" FOREIGN KEY ("farm_id", "crop_cycle_id") REFERENCES "crop_cycles"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_animal_batch_id_fkey" FOREIGN KEY ("farm_id", "animal_batch_id") REFERENCES "animal_batches"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_animal_id_fkey" FOREIGN KEY ("farm_id", "animal_id") REFERENCES "animals"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_withdrawal_overridden_by_id_fkey" FOREIGN KEY ("farm_id", "withdrawal_overridden_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_reversal_of_id_fkey" FOREIGN KEY ("farm_id", "reversal_of_id") REFERENCES "sales"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sales" ADD CONSTRAINT "sales_farm_id_created_by_id_fkey" FOREIGN KEY ("farm_id", "created_by_id") REFERENCES "users"("farm_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Custom constraints, partial unique indexes, and triggers

-- expenses CHECK constraints
ALTER TABLE "expenses"
  ADD CONSTRAINT "chk_expenses_amount_sign"
  CHECK (
    ("reversal_of_id" IS NULL AND "amount" > 0)
    OR ("reversal_of_id" IS NOT NULL AND "amount" < 0)
  );

-- expense_allocations CHECK constraints and partial unique indexes
ALTER TABLE "expense_allocations"
  ADD CONSTRAINT "chk_expense_allocations_target"
  CHECK (
    ("crop_cycle_id" IS NOT NULL AND "animal_batch_id" IS NULL)
    OR ("crop_cycle_id" IS NULL AND "animal_batch_id" IS NOT NULL)
  );

ALTER TABLE "expense_allocations"
  ADD CONSTRAINT "chk_expense_allocations_amount"
  CHECK ("amount" <> 0);

CREATE UNIQUE INDEX "uq_expense_allocations_cycle"
  ON "expense_allocations" ("expense_id", "crop_cycle_id")
  WHERE "crop_cycle_id" IS NOT NULL;

CREATE UNIQUE INDEX "uq_expense_allocations_batch"
  ON "expense_allocations" ("expense_id", "animal_batch_id")
  WHERE "animal_batch_id" IS NOT NULL;

-- Trigger: allocation sign must match its parent expense sign
CREATE OR REPLACE FUNCTION check_allocation_sign()
RETURNS TRIGGER AS $$
DECLARE
  v_expense_amount DECIMAL(14,2);
BEGIN
  SELECT "amount"
    INTO v_expense_amount
    FROM "expenses"
   WHERE "id" = NEW.expense_id
     AND "farm_id" = NEW.farm_id;

  IF v_expense_amount IS NOT NULL AND (
    (v_expense_amount > 0 AND NEW.amount < 0)
    OR (v_expense_amount < 0 AND NEW.amount > 0)
  ) THEN
    RAISE EXCEPTION 'Allocation amount % must have the same sign as expense amount %', NEW.amount, v_expense_amount;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_expense_allocations_check_sign
  BEFORE INSERT OR UPDATE ON "expense_allocations"
  FOR EACH ROW
  EXECUTE FUNCTION check_allocation_sign();

-- Deferred constraint trigger: when an expense has allocations, their sum must equal expense.amount at commit
CREATE OR REPLACE FUNCTION check_allocation_total()
RETURNS TRIGGER AS $$
DECLARE
  v_expense_id UUID;
  v_expense_amount DECIMAL(14,2);
  v_alloc_count INTEGER;
  v_alloc_sum DECIMAL(14,2);
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN
    v_expense_id := NEW.id;
  ELSE
    v_expense_id := NEW.expense_id;
  END IF;

  SELECT "amount"
    INTO v_expense_amount
    FROM "expenses"
   WHERE "id" = v_expense_id;

  IF v_expense_amount IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COUNT(*), COALESCE(SUM("amount"), 0)
    INTO v_alloc_count, v_alloc_sum
    FROM "expense_allocations"
   WHERE "expense_id" = v_expense_id;

  IF v_alloc_count > 0 AND v_alloc_sum <> v_expense_amount THEN
    RAISE EXCEPTION 'Expense % allocation total (%) does not equal expense amount (%)', v_expense_id, v_alloc_sum, v_expense_amount;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER trg_expense_allocations_check_total
  AFTER INSERT OR UPDATE ON "expense_allocations"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION check_allocation_total();

CREATE CONSTRAINT TRIGGER trg_expenses_check_allocation_total
  AFTER INSERT OR UPDATE ON "expenses"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION check_allocation_total();

-- sales CHECK constraints
ALTER TABLE "sales"
  ADD CONSTRAINT "chk_sales_target"
  CHECK (NOT ("crop_cycle_id" IS NOT NULL AND "animal_batch_id" IS NOT NULL));

ALTER TABLE "sales"
  ADD CONSTRAINT "chk_sales_sign"
  CHECK (
    ("reversal_of_id" IS NULL AND "quantity" > 0 AND "total_amount" >= 0 AND "unit_price" >= 0)
    OR ("reversal_of_id" IS NOT NULL AND "quantity" < 0 AND "total_amount" <= 0 AND "unit_price" >= 0)
  );

ALTER TABLE "sales"
  ADD CONSTRAINT "chk_sales_override"
  CHECK (("withdrawal_override_reason" IS NULL) = ("withdrawal_overridden_by_id" IS NULL));

-- Append-only triggers on expenses, expense_allocations, and sales (reuses prevent_modification())
CREATE TRIGGER trg_expenses_no_update
  BEFORE UPDATE ON "expenses"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_expenses_no_delete
  BEFORE DELETE ON "expenses"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_expense_allocations_no_update
  BEFORE UPDATE ON "expense_allocations"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_expense_allocations_no_delete
  BEFORE DELETE ON "expense_allocations"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_sales_no_update
  BEFORE UPDATE ON "sales"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_sales_no_delete
  BEFORE DELETE ON "sales"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_modification();

-- Reversal consistency trigger on expenses and sales
CREATE OR REPLACE FUNCTION check_reversal_matches_original()
RETURNS TRIGGER AS $$
DECLARE
  v_orig_expense RECORD;
  v_orig_sale RECORD;
BEGIN
  IF NEW.reversal_of_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'expenses' THEN
    SELECT "id", "amount", "reversal_of_id"
      INTO v_orig_expense
      FROM "expenses"
     WHERE "id" = NEW.reversal_of_id
       AND "farm_id" = NEW.farm_id;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    IF v_orig_expense.reversal_of_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot reverse a reversal expense (%)', NEW.reversal_of_id;
    END IF;

    IF NEW.amount <> -v_orig_expense.amount THEN
      RAISE EXCEPTION 'Reversal expense amount (%) must equal negated original amount (%)', NEW.amount, -v_orig_expense.amount;
    END IF;
  ELSIF TG_TABLE_NAME = 'sales' THEN
    SELECT "id", "quantity", "total_amount", "reversal_of_id"
      INTO v_orig_sale
      FROM "sales"
     WHERE "id" = NEW.reversal_of_id
       AND "farm_id" = NEW.farm_id;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    IF v_orig_sale.reversal_of_id IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot reverse a reversal sale (%)', NEW.reversal_of_id;
    END IF;

    IF NEW.quantity <> -v_orig_sale.quantity OR NEW.total_amount <> -v_orig_sale.total_amount THEN
      RAISE EXCEPTION 'Reversal sale quantity/total_amount must equal negated original values';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_expenses_check_reversal
  BEFORE INSERT OR UPDATE ON "expenses"
  FOR EACH ROW
  EXECUTE FUNCTION check_reversal_matches_original();

CREATE TRIGGER trg_sales_check_reversal
  BEFORE INSERT OR UPDATE ON "sales"
  FOR EACH ROW
  EXECUTE FUNCTION check_reversal_matches_original();
