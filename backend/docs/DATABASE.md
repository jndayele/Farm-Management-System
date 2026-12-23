# Database Architecture & Schema Documentation

This document records the PostgreSQL / Prisma schema conventions, tenant-isolation rules, migration workflow, and table reference for the Farm Management System API.

## Conventions

- **C1. Naming**: Tables use `snake_case` plural names via `@@map` (`audit_log` is the singular exception). Columns use `snake_case` via `@map`. Enums are mapped with `@@map` in `snake_case`, enum values use `UPPER_SNAKE`, and Prisma models use `PascalCase` singular.
- **C2. Primary keys**: Every model uses a database-generated UUID primary key: `id String @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid`.
- **C3. Timestamps & dates**: Creation and modification timestamps use `Timestamptz(6)` (`createdAt @default(now())`, `updatedAt @updatedAt` on mutable tables). Pure calendar dates use `@db.Date`.
- **C4. Tenant ownership**: Every table except `farms` carries a required `farm_id` UUID foreign key referencing `farms.id`. The sole exception is `audit_log`, where `farm_id` is nullable and has no foreign key so pre-farm and historical events remain intact.
- **C5. Tenant-safe composite foreign keys**: Every tenant model with a required `farm_id` declares `@@unique([farmId, id])`. Every relation from one tenant model to another tenant model references `[farmId, id]` via `[farmId, <parentId>]`. Optional relations use the same composite form. All foreign keys use `onDelete: Restrict` (never cascading deletes). Relations directly to `farms` use the single column `farm_id`.
- **C6. Soft deletes**: Models marked as soft-deletable carry `deletedAt DateTime? @db.Timestamptz(6)`. Ledger tables (`stock_movements`, `expenses`, `sales`, `audit_log`) never have `deleted_at` and are corrected only with reversal rows (or left immutable in the case of `audit_log`).
- **C7. Numeric precision**: Money totals use `Decimal(14,2)`; unit prices use `Decimal(12,2)`; unit costs and average costs use `Decimal(14,4)`; quantities use `Decimal(12,3)`.
- **C8. Indexing**: Every foreign-key lookup path and list/filter path is indexed, always with `farm_id` as the leading column for tenant-scoped queries.
- **C9. Hand-written SQL constraints**: Rules Prisma cannot express declaratively (`CHECK` constraints, partial unique indexes, triggers) live in the same migration SQL as the models that introduce them. Constraints are named `chk_<table>_<rule>` and unique indexes are named `uq_<table>_<columns>`.
- **C10. Immutable migrations**: Never edit a migration after it has been applied and committed. Fix mistakes by creating a new migration.

## Tenant Isolation

The API enforces multi-tenant isolation at the database layer as well as in application queries:

- All tenant-owned rows belong to a single farm via `farm_id`.
- Every tenant model with a required `farm_id` exposes a composite unique constraint on `(farm_id, id)`.
- Child-to-parent relations between tenant models use composite foreign keys `(farm_id, <parent_id>) -> (farm_id, id)`. PostgreSQL rejects any insert or update where a child row references a parent row belonging to a different farm.
- Foreign keys use `ON DELETE RESTRICT`, preventing accidental cascading deletion of tenant records.

## Ledger and Reversal Rules

The inventory stock ledger (`stock_movements`) is strictly **append-only**:

- Rows have no `updated_at` and no `deleted_at`.
- Database triggers `trg_stock_movements_no_update` and `trg_stock_movements_no_delete` invoke `prevent_modification()`, rejecting any `UPDATE` or `DELETE` at the database level.
- **Sign convention**: `quantity_delta` is signed — positive adds stock (`STOCK_IN`), negative removes stock (`STOCK_OUT`), and `ADJUSTMENT` / `REVERSAL` may be either sign (never zero). `total_cost` is always non-negative (`abs(quantity_delta) * unit_cost`, rounded to 2 decimal places by the service layer).
- **Reversal rules**: Corrections create a new `REVERSAL` row with the negated `quantity_delta`, same `unit_cost`, same target link (`crop_cycle_id` or `animal_batch_id`), and `reversal_of_id` referencing the original movement. `chk_stock_movements_reversal` enforces `(type = 'REVERSAL') = (reversal_of_id IS NOT NULL)`. A unique constraint on `reversal_of_id` guarantees a movement can be reversed at most once.
- **Cost attribution formula**: The cost charged to a crop cycle or animal batch is:
  `SUM(-quantity_delta * unit_cost)` over its linked `stock_movements`. A `STOCK_OUT` contributes a positive cost; its `REVERSAL` (positive `quantity_delta`, same target, same `unit_cost`) cancels it out.
- **Weighted average costing**:
  - `STOCK_IN` updates the item's `average_cost`:
    `new_avg = (old_qty * old_avg + in_qty * in_unit_cost) / (old_qty + in_qty)`.
  - `STOCK_OUT` is costed at the item's current `average_cost` at that moment and leaves `average_cost` unchanged.
  - **Example**: Start with `100 kg` at `GHS 4.0000/kg` (value `GHS 400.00`). Receive `50 kg` at `GHS 7.0000/kg` (value `GHS 350.00`). New quantity is `150 kg`, total value is `GHS 750.00`, and new weighted average cost is `750 / 150 = GHS 5.0000/kg`. Issuing `30 kg` next records `quantity_delta = -30.000`, `unit_cost = 5.0000`, `total_cost = 150.00`, `balance_after = 120.000`, and `average_cost_after = 5.0000`.
- **Worker cost safety**: `activities` intentionally carry **no cost fields** (`unit_cost`, `total_cost`, etc.). Costs live solely on `stock_movements`, so field workers can view and record activities without ever seeing pricing or cost data (enforced further in the service layer).

## Migrations Workflow

### Prerequisites

Ensure PostgreSQL is running (for local development, via Docker Compose):

```bash
npm run db:up
```

Make sure `DATABASE_URL` points to the target database (for example `postgresql://farm:farm@localhost:5432/farm_dev`).

### Creating a Migration (with custom SQL)

1. Edit `prisma/schema.prisma`, then validate and format:
   ```bash
   npx prisma validate
   npx prisma format
   ```
2. Generate the migration without applying it:
   ```bash
   npx prisma migrate dev --name <migration_name> --create-only
   ```
3. Append any required `CHECK` constraints, partial unique indexes, or triggers to the generated `prisma/migrations/<timestamp>_<migration_name>/migration.sql`.
4. Apply the migration to `farm_dev`:
   ```bash
   npm run db:migrate:dev
   ```

### Resetting and Checking Status

- Reset local dev database and reapply all migrations from scratch:
  ```bash
  npx prisma migrate reset --force
  ```
- Confirm migration status:
  ```bash
  npx prisma migrate status
  ```

### Test Database Migration

Vitest uses `tests/setup/globalSetup.ts` with `fileParallelism: false`:

- On startup, it checks whether `TEST_DATABASE_URL` (default `postgresql://farm:farm@localhost:5432/farm_test`) is reachable.
- If reachable, it automatically runs `prisma migrate deploy` against `farm_test` (silent unless it fails).
- If unreachable, it prints a single warning and returns so `npm run test:unit` continues to pass without a running database.
- Integration tests call `resetDatabase()` from `tests/helpers/db.ts`, which refuses to run unless `current_database()` ends with `_test`.

## Tables

### `farms` (`Farm`)

Top-level tenant record representing a single farm organization.

- **Key rules**:
  - Default `currency` is `GHS`; `chk_farms_currency` enforces `char_length(currency) = 3`.
  - Default `timezone` is `Africa/Accra`.
  - Referenced by tenant tables via `farm_id` with `ON DELETE RESTRICT`.

### `users` (`User`)

User accounts belonging to a farm, assigned a `UserRole` (`OWNER`, `MANAGER`, or `WORKER`).

- **Key rules**:
  - Global unique `email` (always stored lowercase by the application).
  - Never deleted; deactivated via `is_active`.
  - Tracks lockout fields (`failed_login_attempts`, `locked_until`); `chk_users_failed_attempts` enforces `failed_login_attempts >= 0`.
  - Indexed on `(farm_id, role)` and `(farm_id, is_active)`, with composite unique `(farm_id, id)`.

### `refresh_tokens` (`RefreshToken`)

Persisted refresh token metadata supporting token rotation and reuse detection.

- **Key rules**:
  - Stores only the unique SHA-256 hex digest (`token_hash`), never raw tokens.
  - Tracks rotation lineage via `family_id` and plain nullable `replaced_by_id` (no FK).
  - Composite FK `(farm_id, user_id) -> users(farm_id, id)` prevents cross-tenant references.
  - Indexed on `(farm_id, user_id)`, `(family_id)`, and `(expires_at)`, with composite unique `(farm_id, id)`.

### `password_reset_tokens` (`PasswordResetToken`)

Single-use password reset token records scoped to a farm and user.

- **Key rules**:
  - Stores only the unique SHA-256 hex digest (`token_hash`).
  - Composite FK `(farm_id, user_id) -> users(farm_id, id)` prevents cross-tenant references.
  - Indexed on `(farm_id, user_id)`, with composite unique `(farm_id, id)`.

### `invitations` (`Invitation`)

Pending or completed user invitations for a farm.

- **Key rules**:
  - Stores `role` (`UserRole`); not `OWNER`-restricted at the database level.
  - Stores only the unique SHA-256 hex digest (`token_hash`).
  - Composite FK `(farm_id, invited_by_id) -> users(farm_id, id)` prevents cross-tenant references.
  - Indexed on `(farm_id, email)`, `(farm_id, expires_at)`, and `(farm_id, invited_by_id)`, with composite unique `(farm_id, id)`.

### `audit_log` (`AuditLog`)

Immutable append-only audit trail recording security and domain events.

- **Key rules**:
  - No `updated_at` and no `deleted_at`.
  - `farm_id` (nullable) and `user_id` (nullable) are plain UUID columns with no foreign keys so events before a farm exists or after data changes remain preserved.
  - Protected by `prevent_modification()` triggers (`trg_audit_log_no_update`, `trg_audit_log_no_delete`), raising an exception stating the table is append-only on any `UPDATE` or `DELETE`.
  - Indexed on `(farm_id, created_at)`, `(farm_id, entity_type, entity_id)`, `(farm_id, user_id, created_at)`, and `(action)`.

### `farm_units` (`FarmUnit`)

Physical farm divisions (`PLOT` or `PEN`) used across crop and livestock operations.

- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - Partial unique index `uq_farm_units_farm_type_name` on `(farm_id, type, lower(name)) WHERE deleted_at IS NULL` enforces case-insensitive uniqueness among active units per farm and type.
  - `chk_farm_units_area` enforces `area IS NULL OR area > 0` (`Decimal(10,2)`).
  - `chk_farm_units_capacity` enforces `capacity IS NULL OR capacity > 0`.
  - Indexed on `(farm_id, type, deleted_at)`, with composite unique `(farm_id, id)`.

### `crop_cycles` (`CropCycle`)

Crop planting and harvest cycles tied to a specific farm plot (`farm_units`).

- **Cycle status flow**: `PLANNED -> GROWING -> HARVESTED -> CLOSED`. `harvested_at` (`@db.Date`) is set when status transitions to `HARVESTED`, and `closed_at` (`@db.Timestamptz(6)`) is set when closed.
- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - Required composite FKs `(farm_id, farm_unit_id) -> farm_units(farm_id, id)` and `(farm_id, created_by_id) -> users(farm_id, id)` with `ON DELETE RESTRICT`.
  - `chk_crop_cycles_dates` enforces `expected_harvest_date IS NULL OR planting_date IS NULL OR expected_harvest_date >= planting_date`.
  - `chk_crop_cycles_area` enforces `area_planted IS NULL OR area_planted > 0` (`Decimal(10,2)`).
  - Indexed on `(farm_id, status, deleted_at)`, `(farm_id, farm_unit_id)`, `(farm_id, expected_harvest_date)`, and `(farm_id, created_by_id)`, with composite unique `(farm_id, id)`.

### `animal_batches` (`AnimalBatch`)

Livestock cohorts tracked at the batch level (and optionally by individual animal for non-poultry species).

- **Batch counts rule**: `initial_count` records the starting headcount and `current_count` is maintained by services in later phases. `chk_animal_batches_counts` enforces `initial_count > 0 AND current_count >= 0`.
- **Poultry rule**: Poultry batches stay batch-only. `chk_animal_batches_poultry_untracked` rejects rows where `livestock_type IN ('BROILER', 'LAYER') AND track_individuals` is true.
- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - `start_date` (`@db.Date`) records hatch or arrival date and anchors vaccination schedules.
  - Optional composite FK `(farm_id, farm_unit_id) -> farm_units(farm_id, id)` and required composite FK `(farm_id, created_by_id) -> users(farm_id, id)` with `ON DELETE RESTRICT`.
  - Status uses `BatchStatus` (`ACTIVE`, `CLOSED`).
  - Indexed on `(farm_id, status, deleted_at)`, `(farm_id, livestock_type)`, `(farm_id, farm_unit_id)`, and `(farm_id, created_by_id)`, with composite unique `(farm_id, id)`.

### `animals` (`Animal`)

Individual tracked animals belonging to an `animal_batches` record.

- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - Partial unique index `uq_animals_farm_tag` on `(farm_id, lower(tag_number)) WHERE deleted_at IS NULL` enforces case-insensitive tag uniqueness among active animals per farm.
  - Composite FK `(farm_id, animal_batch_id) -> animal_batches(farm_id, id)` with `ON DELETE RESTRICT`.
  - Uses `AnimalSex` (`MALE`, `FEMALE`, `UNKNOWN`) and `AnimalStatus` (`ACTIVE`, `SOLD`, `DEAD`, `CULLED`).
  - Indexed on `(farm_id, animal_batch_id, status)`, with composite unique `(farm_id, id)`.

### `production` (`Production`)

Recorded farm production outputs linked to an animal batch and optionally an individual animal.

- **Key rules**:
  - Uses `ProductType` (`CROP_PRODUCE`, `EGGS`, `MILK`, `MEAT`, `LIVE_ANIMALS`, `OTHER`) and `MeasureUnit` (`KG`, `G`, `BAG`, `LITRE`, `CRATE`, `PIECE`). Each item uses a single unit with no conversions.
  - `quantity` uses `Decimal(12,3)`; `chk_production_quantity` enforces `quantity > 0`.
  - Required composite FKs `(farm_id, animal_batch_id) -> animal_batches(farm_id, id)` and `(farm_id, recorded_by_id) -> users(farm_id, id)`, plus optional `(farm_id, animal_id) -> animals(farm_id, id)`, all with `ON DELETE RESTRICT`.
  - Trigger `trg_production_check_animal_batch` (`check_production_animal_batch()`) rejects inserts or updates when `animal_id` belongs to a different `animal_batch_id` than the row's batch.
  - Indexed on `(farm_id, animal_batch_id, production_date)`, `(farm_id, product_type, production_date)`, `(farm_id, animal_id)`, and `(farm_id, recorded_by_id)`, with composite unique `(farm_id, id)`.

### `inventory_items` (`InventoryItem`)

Consumable farm stock items (feed, fertiliser, seed, pesticide, drug, vaccine, or other) tracked in a single `MeasureUnit` with weighted average costing.

- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - Partial unique index `uq_inventory_items_farm_name` on `(farm_id, lower(name)) WHERE deleted_at IS NULL` enforces case-insensitive uniqueness among active items per farm.
  - `chk_inventory_items_quantity` enforces `current_quantity >= 0` (stock can never go below zero).
  - `chk_inventory_items_avg_cost` enforces `average_cost >= 0`, `chk_inventory_items_reorder` enforces `reorder_level >= 0`, and `chk_inventory_items_withdrawal` enforces `withdrawal_days IS NULL OR withdrawal_days >= 0` (meaningful for `DRUG` items).
  - Indexed on `(farm_id, category, deleted_at)`, `(farm_id, is_active, deleted_at)`, and `(farm_id, expiry_date)`, with composite unique `(farm_id, id)`.

### `stock_movements` (`StockMovement`)

Immutable append-only ledger recording every inventory quantity change, its cost snapshot, and optional target cycle or batch attribution.

- **Key rules**:
  - No `updated_at` and no `deleted_at`; protected by `trg_stock_movements_no_update` and `trg_stock_movements_no_delete` calling `prevent_modification()`.
  - `chk_stock_movements_delta` enforces `quantity_delta <> 0`.
  - `chk_stock_movements_costs` enforces `unit_cost >= 0`, `total_cost >= 0`, `balance_after >= 0`, and `average_cost_after >= 0`.
  - `chk_stock_movements_one_target` enforces at most one of `crop_cycle_id` or `animal_batch_id`.
  - `chk_stock_movements_reversal` enforces `(type = 'REVERSAL') = (reversal_of_id IS NOT NULL)`; unique constraint on `reversal_of_id` ensures a movement is reversed at most once.
  - `chk_stock_movements_direction` enforces `STOCK_IN` has positive delta and `STOCK_OUT` has negative delta (`ADJUSTMENT` and `REVERSAL` may be either sign).
  - All relations use composite tenant-safe FKs with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, inventory_item_id, occurred_at)`, `(farm_id, crop_cycle_id)`, `(farm_id, animal_batch_id)`, `(farm_id, type, occurred_at)`, and `(farm_id, performed_by_id)`, with composite unique `(farm_id, id)`.

### `activities` (`Activity`)

Operational field and livestock activity records (`PLANTING`, `INPUT_APPLICATION`, `IRRIGATION`, `WEEDING`, `PEST_CONTROL`, `HARVEST`, `FEEDING`, `MORTALITY`, `OTHER`).

- **Worker-safety note**: `activities` intentionally hold **no cost fields**; costs stay on the linked `stock_movements` row so field workers can access activities safely.
- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - `chk_activities_one_target` enforces at most one of `crop_cycle_id` or `animal_batch_id`.
  - `chk_activities_quantity` enforces `quantity IS NULL OR quantity >= 0`.
  - Unique `stock_movement_id` enforces at most one activity per stock movement.
  - Trigger `trg_activities_check_animal_batch` (`check_activity_animal_batch()`) requires `animal_batch_id` whenever `animal_id` is set and rejects rows where the animal belongs to a different batch.
  - All relations use composite tenant-safe FKs with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, crop_cycle_id, activity_date)`, `(farm_id, animal_batch_id, activity_date)`, `(farm_id, type, activity_date)`, `(farm_id, performed_by_id, activity_date)`, `(farm_id, animal_id)`, and `(farm_id, inventory_item_id)`, with composite unique `(farm_id, id)`.

### `vaccination_templates` (`VaccinationTemplate`)

Per-farm vaccination schedule templates grouped by `LivestockType`.

- **Sample flag**: Templates are copied per farm from seeded defaults and marked `is_sample = true` ("sample, confirm with a vet"). Owners and managers can edit their farm's templates.
- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - Partial unique index `uq_vaccination_templates_farm_name` on `(farm_id, lower(name)) WHERE deleted_at IS NULL` enforces case-insensitive uniqueness among active templates per farm.
  - Indexed on `(farm_id, livestock_type, deleted_at)`, with composite unique `(farm_id, id)`.

### `vaccination_template_items` (`VaccinationTemplateItem`)

Individual vaccine doses within a `vaccination_templates` schedule.

- **Schedule generation rule**: When registering an animal batch (Phase 10), each template item produces a `health_records` row with `status = SCHEDULED` and `scheduled_date = batch.start_date + item.age_in_days`, linked via `template_item_id`.
- **Key rules**:
  - `chk_vaccination_template_items_age` enforces `age_in_days >= 0`.
  - Unique index `uq_vaccination_template_items_unique` on `(template_id, age_in_days, lower(vaccine_name))` prevents duplicate doses at the same age within a template.
  - Composite FK `(farm_id, template_id) -> vaccination_templates(farm_id, id)` with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, template_id, sort_order)`, with composite unique `(farm_id, id)`.

### `health_records` (`HealthRecord`)

Scheduled and completed vaccinations, treatments, checkups, and other health events for an animal batch (and optionally an individual animal).

- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - `chk_health_records_completed` enforces `status <> 'COMPLETED' OR administered_date IS NOT NULL`.
  - `chk_health_records_scheduled` enforces `status <> 'SCHEDULED' OR scheduled_date IS NOT NULL`.
  - Unique `stock_movement_id` enforces at most one health record per stock-out movement.
  - Trigger `trg_health_records_check_animal_batch` (`check_health_record_animal_batch()`) rejects rows where `animal_id` belongs to a different `animal_batch_id`.
  - All relations use composite tenant-safe FKs with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, status, scheduled_date)`, `(farm_id, animal_batch_id, deleted_at)`, `(farm_id, type, administered_date)`, `(farm_id, animal_id)`, `(farm_id, template_item_id)`, `(farm_id, inventory_item_id)`, `(farm_id, administered_by_id)`, and `(farm_id, created_by_id)`, with composite unique `(farm_id, id)`.

### `withdrawal_records` (`WithdrawalRecord`)

Drug withdrawal periods generated when logging treatments that use inventory drugs with `withdrawal_days`.

- **Withdrawal rule**: When a treatment is logged in Phase 10, `end_date = start_date + withdrawal_days`. Active (non-voided) withdrawal records block sales of that batch's `EGGS`, `MILK`, and `MEAT` until `end_date` passes. A manager may override a withdrawal block only with a recorded reason (stored on the sale in prompt 2.5 and in `audit_log`).
- **Voided records**: When a treatment record is corrected or soft-deleted, `voided_at` is set on the withdrawal record; voided records no longer block sales.
- **Key rules**:
  - `chk_withdrawal_records_days` enforces `withdrawal_days >= 0 AND end_date >= start_date`.
  - Unique `health_record_id` ensures at most one withdrawal record per health record.
  - All relations use composite tenant-safe FKs with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, animal_batch_id, end_date)`, `(farm_id, animal_id)`, and `(farm_id, inventory_item_id)`, with composite unique `(farm_id, id)`.

### `expense_categories` (`ExpenseCategory`)

Per-farm expense categories (for example, Labour, Utilities, Maintenance).

- **Key rules**:
  - `@@unique([farm_id, name])` prevents duplicate category names within the same farm while allowing the same name across farms.
  - `is_system` flags built-in categories (such as `Labour`) that cannot be renamed or removed (enforced at the service layer).
  - Indexed via the composite unique constraints `(farm_id, id)` and `(farm_id, name)`.

### `expenses` (`Expense`)

Immutable append-only financial expense ledger.

- **Reversal rules and sign convention**:
  - Original rows (`reversal_of_id IS NULL`) must have `amount > 0`.
  - Reversal rows (`reversal_of_id IS NOT NULL`) must have `amount < 0` and must negate the original's `amount` exactly (`check_reversal_matches_original()`).
  - Reversals of reversals are forbidden, and unique `reversal_of_id` prevents reversing the same expense twice.
- **Key rules**:
  - No `updated_at` and no `deleted_at`; protected by `trg_expenses_no_update` and `trg_expenses_no_delete` calling `prevent_modification()`.
  - Composite FKs `(farm_id, category_id) -> expense_categories(farm_id, id)`, `(farm_id, reversal_of_id) -> expenses(farm_id, id)`, and `(farm_id, created_by_id) -> users(farm_id, id)` with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, expense_date)`, `(farm_id, category_id, expense_date)`, and `(farm_id, created_by_id)`, with composite unique `(farm_id, id)`.

### `expense_allocations` (`ExpenseAllocation`)

Append-only attribution rows assigning an expense's amount to crop cycles or animal batches.

- **Allocation model**:
  - **Single link**: one allocation row equal to the full expense amount.
  - **Shared cost**: multiple allocation rows split across cycles/batches (equally or manually entered at creation time).
  - **Farm-level overhead**: zero allocation rows (not attributed to any cycle or batch).
- **Key rules**:
  - No `updated_at`; protected by `trg_expense_allocations_no_update` and `trg_expense_allocations_no_delete` calling `prevent_modification()`.
  - `chk_expense_allocations_target` enforces exactly one of `crop_cycle_id` or `animal_batch_id`.
  - `chk_expense_allocations_amount` enforces `amount <> 0`.
  - Partial unique indexes `uq_expense_allocations_cycle` and `uq_expense_allocations_batch` prevent allocating the same expense to the same cycle or batch twice.
  - `check_allocation_sign()` ensures each allocation's sign matches its parent expense's sign.
  - Deferred constraint trigger `check_allocation_total()` (`DEFERRABLE INITIALLY DEFERRED` on `expenses` and `expense_allocations`) enforces at commit that when an expense has one or more allocations, `SUM(amount) = expense.amount` exactly.
  - Indexed on `(farm_id, expense_id)`, `(farm_id, crop_cycle_id)`, and `(farm_id, animal_batch_id)`, with composite unique `(farm_id, id)`.

### `sales` (`Sale`)

Immutable append-only sales revenue ledger.

- **Reversal rules and sign convention**:
  - Original rows (`reversal_of_id IS NULL`) must have `quantity > 0`, `total_amount >= 0`, and `unit_price >= 0`.
  - Reversal rows (`reversal_of_id IS NOT NULL`) must have `quantity < 0`, `total_amount <= 0`, `unit_price >= 0`, and must negate the original's `quantity` and `total_amount` exactly (`check_reversal_matches_original()`).
  - Reversals of reversals are forbidden, and unique `reversal_of_id` prevents reversing the same sale twice.
- **Withdrawal override fields**:
  - When a manager overrides an active withdrawal block on `EGGS`, `MILK`, or `MEAT`, both `withdrawal_override_reason` and `withdrawal_overridden_by_id` must be recorded (`chk_sales_override`).
- **Profit calculation (Phases 7 & 8)**:
  - Because `sales.total_amount`, `stock_movements`, and `expense_allocations.amount` are all signed, reversals cancel originals automatically:
    - `revenue = SUM(sales.total_amount)` for the cycle or batch
    - `stock_cost = SUM(-stock_movements.quantity_delta * stock_movements.unit_cost)` for linked movements
    - `allocated_expenses = SUM(expense_allocations.amount)` for linked allocations (including Labour)
    - `profit = revenue - stock_cost - allocated_expenses`
- **Key rules**:
  - No `updated_at` and no `deleted_at`; protected by `trg_sales_no_update` and `trg_sales_no_delete` calling `prevent_modification()`.
  - `chk_sales_target` enforces at most one of `crop_cycle_id` or `animal_batch_id`.
  - All relations use composite tenant-safe FKs with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, sale_date)`, `(farm_id, crop_cycle_id)`, `(farm_id, animal_batch_id)`, `(farm_id, product_type, sale_date)`, `(farm_id, animal_id)`, `(farm_id, withdrawal_overridden_by_id)`, and `(farm_id, created_by_id)`, with composite unique `(farm_id, id)`.

### `tasks` (`Task`)

Operational tasks with due dates, status, priority, and optional assignment to a single user.

- **Task types and statuses**: `TaskType` (`GENERAL`, `VACCINATION`, `HARVEST`), `TaskStatus` (`PENDING`, `IN_PROGRESS`, `DONE`, `CANCELLED`), and `TaskPriority` (`LOW`, `MEDIUM`, `HIGH`). Defaults are `GENERAL`, `PENDING`, and `MEDIUM`.
- **Worker visibility rule**: A task may be assigned to one user via `assigned_to_id`. Workers see only their own assigned tasks (enforced at the service layer).
- **Vaccination link**: A `Task` may reference one scheduled vaccination `health_records` row via `health_record_id`. The unique constraint on `health_record_id` guarantees at most one task per health record.
- **Key rules**:
  - Soft-deletable via `deleted_at`.
  - `chk_tasks_completed` enforces `(status = 'DONE') = (completed_at IS NOT NULL)`.
  - `chk_tasks_completed_by` enforces `completed_by_id IS NULL OR completed_at IS NOT NULL`.
  - `chk_tasks_one_target` enforces at most one of `crop_cycle_id` or `animal_batch_id`.
  - Optional composite FKs `(farm_id, assigned_to_id)`, `(farm_id, completed_by_id)`, `(farm_id, crop_cycle_id)`, `(farm_id, animal_batch_id)`, and `(farm_id, health_record_id)`, plus required `(farm_id, created_by_id) -> users(farm_id, id)`, all with `ON DELETE RESTRICT`.
  - Indexed on `(farm_id, status, due_date)`, `(farm_id, assigned_to_id, status)`, `(farm_id, crop_cycle_id)`, `(farm_id, animal_batch_id)`, `(farm_id, created_by_id)`, and `(farm_id, completed_by_id)`, with composite unique `(farm_id, id)` and `(farm_id, health_record_id)`.

### `alerts` (`Alert`)

In-app notifications created per recipient user for vaccination due, harvest due, low stock, near expiry, overdue task, and task assigned events (`AlertType`).

- **Per-recipient design**: Each alert is stored as one row per recipient user (`user_id`), so read state (`read_at`) is tracked independently per user even when the same event notifies several users. The same event can also be stored once for each user who should receive it.
- **De-duplication guarantee**: `@@unique([user_id, dedupe_key])` prevents creating the same alert twice for the same recipient and event. The same `dedupe_key` may exist for a different user (or farm).
- **Dedupe-key format convention**: Jobs build `dedupe_key` as `<EVENT>:<entity-or-scope>:<period-or-recipient>`, for example `LOW_STOCK:<itemId>:<yyyy-mm-dd>`, `NEAR_EXPIRY:<itemId>:<yyyy-mm-dd>`, `VACCINATION_DUE:<healthRecordId>:<yyyy-mm-dd>`, `HARVEST_DUE:<cropCycleId>:<yyyy-mm-dd>`, `TASK_OVERDUE:<taskId>:<recipientUserId>`, and `TASK_ASSIGNED:<taskId>:<recipientUserId>`. The key must be non-empty (`chk_alerts_dedupe_not_empty`).
- **Optional entity reference**: `entity_type` (for example `inventory_item`, `task`, `health_record`, `crop_cycle`) and `entity_id` (UUID) record the source entity without a foreign key so alerts survive unrelated changes.
- **Delivery fields**: `read_at` tracks in-app read state, `email_sent_at` marks optional email delivery, and `email_error` records the last email failure.
- **Worker cost safety**: Alert messages must never contain costs or prices, because workers receive alerts.
- **Key rules**:
  - No `updated_at`; alerts are immutable except for read/email delivery fields.
  - Composite FKs `(farm_id, user_id) -> users(farm_id, id)` and `farm_id -> farms(id)` with `ON DELETE RESTRICT`.
  - `chk_alerts_dedupe_not_empty` enforces `char_length(dedupe_key) > 0`.
  - Indexed on `(farm_id, user_id, read_at, created_at)` and `(farm_id, type, created_at)`, with composite unique `(farm_id, id)` and `(user_id, dedupe_key)`.

## Tenant-scoped client

`src/config/tenantDatabase.ts` exports `tenantDb(farmId, options?)`, a Prisma client extension factory that restricts every query to a single farm. Services must use this client for all tenant data.

### Usage

```ts
import { tenantDb } from '../config/tenantDatabase.js';

const db = tenantDb(farmId);

const tasks = await db.task.findMany();
const created = await db.task.create({
  data: { title: 'Irrigate plot A', dueDate, createdById: userId },
});
```

- `farmId` must be a valid UUID; invalid values throw `TenantViolationError` before any client is built.
- Every tenant model is derived at runtime from Prisma's `dmmf` metadata (all models with a `farmId` field except `Farm` and `AuditLog`).
- `tenantDb(farmId)` scopes reads and writes, sets `farmId` on creates, and hides soft-deleted rows.
- `tenantDb(farmId, { includeDeleted: true })` disables only the automatic `deletedAt: null` filter. Use it only for admin or audit flows that must inspect deleted rows; `farmId` scoping still applies.
- `tenantDb(farmId).$transaction(async (tx) => ...)` works out of the box: the interactive transaction client carries the same tenant scoping and raw-SQL blocking.
- Global models (`Farm`, `AuditLog`) pass through unchanged. `AuditLog` is written only through the dedicated audit service in Phase 3.

### Data access rules

- **Services use `tenantDb` only.** Never import `getPrisma()` in service code for tenant tables.
- **Never bypass the tenant client** for tenant data, including reads by primary key. A row ID from another farm must resolve as missing (`null` or `P2025`), not leak or be modified.
- **`includeDeleted` is for admin or audit use only.** Normal feature services must use the default hidden-deleted behavior.
- **No raw SQL on tenant data** (`$queryRaw`, `$queryRawUnsafe`, `$executeRaw`, `$executeRawUnsafe` throw on the tenant client), except in reviewed report queries that explicitly include `farm_id`.

### Automatic argument rewriting

- **Reads** (`findFirst`, `findFirstOrThrow`, `findMany`, `findUnique`, `findUniqueOrThrow`, `count`, `aggregate`, `groupBy`): `farmId` is injected into `where` with AND semantics. Soft-delete models also receive `deletedAt: null` unless `includeDeleted` is true.
- **Writes with a `where`** (`update`, `updateMany`, `updateManyAndReturn`, `delete`, `deleteMany`, `upsert`): `farmId` is injected into `where` the same way. Updates and deletes on soft-delete models also filter `deletedAt: null` unless `includeDeleted` is true. Upsert's create branch gets `farmId` set on its data.
- **Creates** (`create`, `createMany`, `createManyAndReturn`, upsert's create branch): `farmId` is set on `data`, and on every array item for `createMany`/`createManyAndReturn`.
- **Conflicts**: if caller-supplied `where.farmId` or `data.farmId` differs from the tenant's `farmId`, the client throws `TenantViolationError` before querying. A matching `farmId` is accepted. `TenantViolationError` messages include only model and operation names, never IDs or values.
- **Soft delete**: soft-deletable models are `FarmUnit`, `CropCycle`, `AnimalBatch`, `Animal`, `InventoryItem`, `Activity`, `VaccinationTemplate`, `HealthRecord`, and `Task`.

### Blocked operations

All blocked operations throw `TenantViolationError` before reaching the database.

- **Append-only ledgers** (`StockMovement`, `Expense`, `ExpenseAllocation`, `Sale`): `update`, `updateMany`, `updateManyAndReturn`, `delete`, `deleteMany`, and `upsert` are blocked. Create a reversal row instead. `create`, `createMany`, and `createManyAndReturn` are allowed.
- **Hard delete**: `delete` and `deleteMany` are allowed only on `RefreshToken`, `PasswordResetToken`, `Invitation`, `Alert`, and `VaccinationTemplateItem`. Every other tenant model must be soft-deleted (set `deletedAt`) or corrected with a reversal row.
- **Raw SQL**: `$queryRaw`, `$queryRawUnsafe`, `$executeRaw`, and `$executeRawUnsafe` are overridden on the tenant client (and its interactive transaction client) to throw `TenantViolationError`. Reviewed reports that require raw SQL must use the base client and explicitly filter by `farm_id`.

### Not covered by the extension

- **Nested writes**: the extension does not rewrite nested `create`/`update`/`connect` payloads. The top-level row gets `farmId`, Prisma propagates the parent's shared `farmId` into nested children, and the database's `NOT NULL farm_id` plus composite foreign keys reject any nested write that references or links rows from another farm. Service code must still pass consistent tenant relations; a mismatched nested relation fails at the database rather than by a `TenantViolationError`.
- **Raw SQL on the base client**: `getPrisma()` remains unscoped for migrations, maintenance, tests, and reviewed cross-tenant report queries. Never use it for tenant service queries.

## Entity-Relationship Diagram

Hand-written ERD of all tables and their relationships, matching `prisma/schema.prisma`:

```mermaid
erDiagram
    farms {
        uuid id PK
        text name
        text region
        text currency
        text timezone
        timestamptz created_at
        timestamptz updated_at
    }

    users {
        uuid id PK
        uuid farm_id FK
        text email UK
        text password_hash
        enum role
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    refresh_tokens {
        uuid id PK
        uuid farm_id FK
        uuid user_id FK
        text token_hash UK
        uuid family_id
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    password_reset_tokens {
        uuid id PK
        uuid farm_id FK
        uuid user_id FK
        text token_hash UK
        timestamptz expires_at
        timestamptz used_at
        timestamptz created_at
    }

    invitations {
        uuid id PK
        uuid farm_id FK
        text email
        enum role
        text token_hash UK
        uuid invited_by_id FK
        timestamptz expires_at
        timestamptz created_at
    }

    audit_log {
        uuid id PK
        uuid farm_id
        uuid user_id
        text action
        text entity_type
        uuid entity_id
        jsonb before
        jsonb after
        jsonb metadata
        timestamptz created_at
    }

    farm_units {
        uuid id PK
        uuid farm_id FK
        enum type
        text name
        decimal area
        enum area_unit
        int capacity
        boolean is_active
        timestamptz created_at
        timestamptz deleted_at
    }

    crop_cycles {
        uuid id PK
        uuid farm_id FK
        uuid farm_unit_id FK
        text name
        text crop_name
        enum status
        date planting_date
        date expected_harvest_date
        date harvested_at
        uuid created_by_id FK
        timestamptz created_at
        timestamptz deleted_at
    }

    animal_batches {
        uuid id PK
        uuid farm_id FK
        uuid farm_unit_id FK
        text name
        enum livestock_type
        int initial_count
        int current_count
        date start_date
        boolean track_individuals
        enum status
        uuid created_by_id FK
        timestamptz created_at
        timestamptz deleted_at
    }

    animals {
        uuid id PK
        uuid farm_id FK
        uuid animal_batch_id FK
        text tag_number
        enum sex
        date birth_date
        enum status
        timestamptz created_at
        timestamptz deleted_at
    }

    production {
        uuid id PK
        uuid farm_id FK
        uuid animal_batch_id FK
        uuid animal_id FK
        enum product_type
        decimal quantity
        enum unit
        date production_date
        uuid recorded_by_id FK
        timestamptz created_at
    }

    inventory_items {
        uuid id PK
        uuid farm_id FK
        text name
        enum category
        enum unit
        text sku
        decimal current_quantity
        decimal average_cost
        decimal reorder_level
        date expiry_date
        int withdrawal_days
        boolean is_active
        timestamptz created_at
        timestamptz deleted_at
    }

    stock_movements {
        uuid id PK
        uuid farm_id FK
        uuid inventory_item_id FK
        enum type
        decimal quantity_delta
        decimal unit_cost
        decimal total_cost
        decimal balance_after
        decimal average_cost_after
        uuid crop_cycle_id FK
        uuid animal_batch_id FK
        uuid reversal_of_id FK
        uuid performed_by_id FK
        timestamptz occurred_at
        timestamptz created_at
    }

    activities {
        uuid id PK
        uuid farm_id FK
        enum type
        date activity_date
        uuid crop_cycle_id FK
        uuid animal_batch_id FK
        uuid animal_id FK
        uuid inventory_item_id FK
        decimal quantity
        enum unit
        uuid stock_movement_id FK
        uuid performed_by_id FK
        timestamptz created_at
        timestamptz deleted_at
    }

    vaccination_templates {
        uuid id PK
        uuid farm_id FK
        text name
        enum livestock_type
        text description
        boolean is_sample
        boolean is_active
        timestamptz created_at
        timestamptz deleted_at
    }

    vaccination_template_items {
        uuid id PK
        uuid farm_id FK
        uuid template_id FK
        text vaccine_name
        int age_in_days
        text description
        int sort_order
        timestamptz created_at
        timestamptz updated_at
    }

    health_records {
        uuid id PK
        uuid farm_id FK
        uuid animal_batch_id FK
        uuid animal_id FK
        enum type
        enum status
        text title
        date scheduled_date
        date administered_date
        uuid template_item_id FK
        uuid inventory_item_id FK
        uuid stock_movement_id FK
        uuid administered_by_id FK
        uuid created_by_id FK
        timestamptz created_at
        timestamptz deleted_at
    }

    withdrawal_records {
        uuid id PK
        uuid farm_id FK
        uuid animal_batch_id FK
        uuid animal_id FK
        uuid health_record_id FK
        uuid inventory_item_id FK
        date start_date
        int withdrawal_days
        date end_date
        timestamptz voided_at
        timestamptz created_at
    }

    expense_categories {
        uuid id PK
        uuid farm_id FK
        text name
        boolean is_system
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    expenses {
        uuid id PK
        uuid farm_id FK
        uuid category_id FK
        text description
        decimal amount
        date expense_date
        text payee
        uuid reversal_of_id FK
        text reversal_reason
        uuid created_by_id FK
        timestamptz created_at
    }

    expense_allocations {
        uuid id PK
        uuid farm_id FK
        uuid expense_id FK
        uuid crop_cycle_id FK
        uuid animal_batch_id FK
        decimal amount
        timestamptz created_at
    }

    sales {
        uuid id PK
        uuid farm_id FK
        enum product_type
        text description
        uuid crop_cycle_id FK
        uuid animal_batch_id FK
        uuid animal_id FK
        decimal quantity
        enum unit
        decimal unit_price
        decimal total_amount
        date sale_date
        text withdrawal_override_reason
        uuid withdrawal_overridden_by_id FK
        uuid reversal_of_id FK
        uuid created_by_id FK
        timestamptz created_at
    }

    tasks {
        uuid id PK
        uuid farm_id FK
        text title
        enum type
        enum status
        enum priority
        date due_date
        uuid assigned_to_id FK
        uuid crop_cycle_id FK
        uuid animal_batch_id FK
        uuid health_record_id FK
        timestamptz completed_at
        uuid completed_by_id FK
        uuid created_by_id FK
        timestamptz created_at
        timestamptz deleted_at
    }

    alerts {
        uuid id PK
        uuid farm_id FK
        uuid user_id FK
        enum type
        text title
        text message
        text dedupe_key
        timestamptz read_at
        timestamptz sent_at
        timestamptz created_at
    }

    farms ||--o{ users : has
    farms ||--o{ refresh_tokens : has
    farms ||--o{ password_reset_tokens : has
    farms ||--o{ invitations : has
    farms ||--o{ farm_units : has
    farms ||--o{ crop_cycles : has
    farms ||--o{ animal_batches : has
    farms ||--o{ animals : has
    farms ||--o{ production : has
    farms ||--o{ inventory_items : has
    farms ||--o{ stock_movements : has
    farms ||--o{ activities : has
    farms ||--o{ vaccination_templates : has
    farms ||--o{ vaccination_template_items : has
    farms ||--o{ health_records : has
    farms ||--o{ withdrawal_records : has
    farms ||--o{ expense_categories : has
    farms ||--o{ expenses : has
    farms ||--o{ expense_allocations : has
    farms ||--o{ sales : has
    farms ||--o{ tasks : has
    farms ||--o{ alerts : has

    users ||--o{ refresh_tokens : owns
    users ||--o{ password_reset_tokens : owns
    users ||--o{ invitations : invites
    users ||--o{ crop_cycles : creates
    users ||--o{ animal_batches : creates
    users ||--o{ production : records
    users ||--o{ stock_movements : performs
    users ||--o{ activities : performs
    users ||--o{ health_records : creates_or_adminsters
    users ||--o{ expenses : creates
    users ||--o{ sales : creates_or_overrides
    users ||--o{ tasks : creates_assigns_or_completes
    users ||--o{ alerts : receives

    farm_units ||--o{ crop_cycles : contains
    farm_units |o--o{ animal_batches : optionally_contains

    crop_cycles |o--o{ stock_movements : attributed_to
    crop_cycles |o--o{ activities : has
    crop_cycles |o--o{ expense_allocations : receives
    crop_cycles |o--o{ sales : has
    crop_cycles |o--o{ tasks : has

    animal_batches ||--o{ animals : contains
    animal_batches ||--o{ production : produces
    animal_batches |o--o{ stock_movements : attributed_to
    animal_batches |o--o{ activities : has
    animal_batches ||--o{ health_records : has
    animal_batches ||--o{ withdrawal_records : has
    animal_batches |o--o{ expense_allocations : receives
    animal_batches |o--o{ sales : has
    animal_batches |o--o{ tasks : has

    animals |o--o{ production : produces
    animals |o--o{ activities : has
    animals |o--o{ health_records : has
    animals |o--o{ withdrawal_records : has
    animals |o--o{ sales : sold_as

    inventory_items ||--o{ stock_movements : moves
    inventory_items |o--o{ activities : used_in
    inventory_items |o--o{ health_records : used_in
    inventory_items |o--o{ withdrawal_records : used_in

    stock_movements |o--o| activities : recorded_by
    stock_movements |o--o| health_records : recorded_by
    stock_movements |o--o| stock_movements : reverses

    vaccination_templates ||--o{ vaccination_template_items : contains
    vaccination_template_items |o--o{ health_records : schedules

    health_records |o--o| withdrawal_records : creates
    health_records |o--o| tasks : tracked_by

    expense_categories ||--o{ expenses : classifies
    expenses ||--o{ expense_allocations : splits_into
    expenses |o--o| expenses : reverses

    sales |o--o| sales : reverses
```

## Constraint catalogue

Every database-level `CHECK`, unique index, and trigger in the schema, one row each. Prisma-generated `(farm_id, id)` unique indexes are the tenant-safe parent keys used by composite foreign keys. The primary-key indexes on `id` are implicit and omitted.

| Type         | Name                                              | Table                        | Rule enforced                                                                                                       |
| ------------ | ------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| CHECK        | `chk_users_failed_attempts`                       | `users`                      | `failed_login_attempts >= 0`                                                                                        |
| CHECK        | `chk_farm_units_area`                             | `farm_units`                 | `area IS NULL OR area > 0`                                                                                          |
| CHECK        | `chk_farm_units_capacity`                         | `farm_units`                 | `capacity IS NULL OR capacity > 0`                                                                                  |
| CHECK        | `chk_farms_currency`                              | `farms`                      | `char_length(currency) = 3`                                                                                         |
| CHECK        | `chk_crop_cycles_dates`                           | `crop_cycles`                | `expected_harvest_date IS NULL OR planting_date IS NULL OR expected_harvest_date >= planting_date`                  |
| CHECK        | `chk_crop_cycles_area`                            | `crop_cycles`                | `area_planted IS NULL OR area_planted > 0`                                                                          |
| CHECK        | `chk_animal_batches_counts`                       | `animal_batches`             | `initial_count > 0 AND current_count >= 0`                                                                          |
| CHECK        | `chk_animal_batches_poultry_untracked`            | `animal_batches`             | Poultry (`BROILER`, `LAYER`) cannot set `track_individuals = true`                                                  |
| CHECK        | `chk_production_quantity`                         | `production`                 | `quantity > 0`                                                                                                      |
| CHECK        | `chk_inventory_items_quantity`                    | `inventory_items`            | `current_quantity >= 0`                                                                                             |
| CHECK        | `chk_inventory_items_avg_cost`                    | `inventory_items`            | `average_cost >= 0`                                                                                                 |
| CHECK        | `chk_inventory_items_reorder`                     | `inventory_items`            | `reorder_level >= 0`                                                                                                |
| CHECK        | `chk_inventory_items_withdrawal`                  | `inventory_items`            | `withdrawal_days IS NULL OR withdrawal_days >= 0`                                                                   |
| CHECK        | `chk_stock_movements_delta`                       | `stock_movements`            | `quantity_delta <> 0`                                                                                               |
| CHECK        | `chk_stock_movements_costs`                       | `stock_movements`            | `unit_cost`, `total_cost`, `balance_after`, and `average_cost_after` are all `>= 0`                                 |
| CHECK        | `chk_stock_movements_one_target`                  | `stock_movements`            | Not both `crop_cycle_id` and `animal_batch_id` are set                                                              |
| CHECK        | `chk_stock_movements_reversal`                    | `stock_movements`            | `(type = 'REVERSAL') = (reversal_of_id IS NOT NULL)`                                                                |
| CHECK        | `chk_stock_movements_direction`                   | `stock_movements`            | `STOCK_IN` has positive delta, `STOCK_OUT` negative; `ADJUSTMENT`/`REVERSAL` may be either sign                     |
| CHECK        | `chk_activities_one_target`                       | `activities`                 | Not both `crop_cycle_id` and `animal_batch_id` are set                                                              |
| CHECK        | `chk_activities_quantity`                         | `activities`                 | `quantity IS NULL OR quantity >= 0`                                                                                 |
| CHECK        | `chk_vaccination_template_items_age`              | `vaccination_template_items` | `age_in_days >= 0`                                                                                                  |
| CHECK        | `chk_health_records_completed`                    | `health_records`             | `status <> 'COMPLETED' OR administered_date IS NOT NULL`                                                            |
| CHECK        | `chk_health_records_scheduled`                    | `health_records`             | `status <> 'SCHEDULED' OR scheduled_date IS NOT NULL`                                                               |
| CHECK        | `chk_withdrawal_records_days`                     | `withdrawal_records`         | `withdrawal_days >= 0 AND end_date >= start_date`                                                                   |
| CHECK        | `chk_expenses_amount_sign`                        | `expenses`                   | Original rows have `amount > 0`; reversal rows have `amount < 0`                                                    |
| CHECK        | `chk_expense_allocations_target`                  | `expense_allocations`        | Exactly one of `crop_cycle_id` or `animal_batch_id` is set                                                          |
| CHECK        | `chk_expense_allocations_amount`                  | `expense_allocations`        | `amount <> 0`                                                                                                       |
| CHECK        | `chk_sales_target`                                | `sales`                      | Not both `crop_cycle_id` and `animal_batch_id` are set                                                              |
| CHECK        | `chk_sales_sign`                                  | `sales`                      | Original rows have `quantity > 0`, `total_amount >= 0`, `unit_price >= 0`; reversals negate quantity and total      |
| CHECK        | `chk_sales_override`                              | `sales`                      | `withdrawal_override_reason` and `withdrawal_overridden_by_id` are either both set or both null                     |
| CHECK        | `chk_tasks_completed`                             | `tasks`                      | `(status = 'DONE') = (completed_at IS NOT NULL)`                                                                    |
| CHECK        | `chk_tasks_completed_by`                          | `tasks`                      | `completed_by_id IS NULL OR completed_at IS NOT NULL`                                                               |
| CHECK        | `chk_tasks_one_target`                            | `tasks`                      | Not both `crop_cycle_id` and `animal_batch_id` are set                                                              |
| CHECK        | `chk_alerts_dedupe_not_empty`                     | `alerts`                     | `char_length(dedupe_key) > 0`                                                                                       |
| UNIQUE INDEX | `users_email_key`                                 | `users`                      | Global unique `email`                                                                                               |
| UNIQUE INDEX | `users_farm_id_id_key`                            | `users`                      | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `refresh_tokens_token_hash_key`                   | `refresh_tokens`             | Unique `token_hash`                                                                                                 |
| UNIQUE INDEX | `refresh_tokens_farm_id_id_key`                   | `refresh_tokens`             | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `password_reset_tokens_token_hash_key`            | `password_reset_tokens`      | Unique `token_hash`                                                                                                 |
| UNIQUE INDEX | `password_reset_tokens_farm_id_id_key`            | `password_reset_tokens`      | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `invitations_token_hash_key`                      | `invitations`                | Unique `token_hash`                                                                                                 |
| UNIQUE INDEX | `invitations_farm_id_id_key`                      | `invitations`                | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `farm_units_farm_id_id_key`                       | `farm_units`                 | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_farm_units_farm_type_name`                    | `farm_units`                 | Case-insensitive active unit name unique per `(farm_id, type)` (`WHERE deleted_at IS NULL`)                         |
| UNIQUE INDEX | `crop_cycles_farm_id_id_key`                      | `crop_cycles`                | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `animal_batches_farm_id_id_key`                   | `animal_batches`             | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `animals_farm_id_id_key`                          | `animals`                    | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_animals_farm_tag`                             | `animals`                    | Case-insensitive active `tag_number` unique per farm (`WHERE deleted_at IS NULL`)                                   |
| UNIQUE INDEX | `production_farm_id_id_key`                       | `production`                 | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `inventory_items_farm_id_id_key`                  | `inventory_items`            | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_inventory_items_farm_name`                    | `inventory_items`            | Case-insensitive active item name unique per farm (`WHERE deleted_at IS NULL`)                                      |
| UNIQUE INDEX | `stock_movements_reversal_of_id_key`              | `stock_movements`            | A stock movement can be reversed at most once (`reversal_of_id` unique)                                             |
| UNIQUE INDEX | `stock_movements_farm_id_id_key`                  | `stock_movements`            | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `stock_movements_farm_id_reversal_of_id_key`      | `stock_movements`            | Farm-scoped unique `(farm_id, reversal_of_id)`                                                                      |
| UNIQUE INDEX | `activities_stock_movement_id_key`                | `activities`                 | At most one activity per `stock_movement_id`                                                                        |
| UNIQUE INDEX | `activities_farm_id_id_key`                       | `activities`                 | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `activities_farm_id_stock_movement_id_key`        | `activities`                 | Farm-scoped unique `(farm_id, stock_movement_id)`                                                                   |
| UNIQUE INDEX | `vaccination_templates_farm_id_id_key`            | `vaccination_templates`      | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_vaccination_templates_farm_name`              | `vaccination_templates`      | Case-insensitive active template name unique per farm (`WHERE deleted_at IS NULL`)                                  |
| UNIQUE INDEX | `vaccination_template_items_farm_id_id_key`       | `vaccination_template_items` | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_vaccination_template_items_unique`            | `vaccination_template_items` | Unique `(template_id, age_in_days, lower(vaccine_name))`; no duplicate dose at the same age within a template       |
| UNIQUE INDEX | `health_records_stock_movement_id_key`            | `health_records`             | At most one health record per `stock_movement_id`                                                                   |
| UNIQUE INDEX | `health_records_farm_id_id_key`                   | `health_records`             | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `health_records_farm_id_stock_movement_id_key`    | `health_records`             | Farm-scoped unique `(farm_id, stock_movement_id)`                                                                   |
| UNIQUE INDEX | `withdrawal_records_health_record_id_key`         | `withdrawal_records`         | At most one withdrawal record per `health_record_id`                                                                |
| UNIQUE INDEX | `withdrawal_records_farm_id_id_key`               | `withdrawal_records`         | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `withdrawal_records_farm_id_health_record_id_key` | `withdrawal_records`         | Farm-scoped unique `(farm_id, health_record_id)`                                                                    |
| UNIQUE INDEX | `expense_categories_farm_id_id_key`               | `expense_categories`         | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `expense_categories_farm_id_name_key`             | `expense_categories`         | Unique `(farm_id, name)`; duplicate category name forbidden per farm                                                |
| UNIQUE INDEX | `expenses_reversal_of_id_key`                     | `expenses`                   | An expense can be reversed at most once (`reversal_of_id` unique)                                                   |
| UNIQUE INDEX | `expenses_farm_id_id_key`                         | `expenses`                   | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `expenses_farm_id_reversal_of_id_key`             | `expenses`                   | Farm-scoped unique `(farm_id, reversal_of_id)`                                                                      |
| UNIQUE INDEX | `expense_allocations_farm_id_id_key`              | `expense_allocations`        | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `uq_expense_allocations_cycle`                    | `expense_allocations`        | At most one allocation per `(expense_id, crop_cycle_id)` where cycle is set                                         |
| UNIQUE INDEX | `uq_expense_allocations_batch`                    | `expense_allocations`        | At most one allocation per `(expense_id, animal_batch_id)` where batch is set                                       |
| UNIQUE INDEX | `sales_reversal_of_id_key`                        | `sales`                      | A sale can be reversed at most once (`reversal_of_id` unique)                                                       |
| UNIQUE INDEX | `sales_farm_id_id_key`                            | `sales`                      | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `sales_farm_id_reversal_of_id_key`                | `sales`                      | Farm-scoped unique `(farm_id, reversal_of_id)`                                                                      |
| UNIQUE INDEX | `tasks_health_record_id_key`                      | `tasks`                      | At most one task per `health_record_id`                                                                             |
| UNIQUE INDEX | `tasks_farm_id_id_key`                            | `tasks`                      | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `tasks_farm_id_health_record_id_key`              | `tasks`                      | Farm-scoped unique `(farm_id, health_record_id)`                                                                    |
| UNIQUE INDEX | `alerts_farm_id_id_key`                           | `alerts`                     | Unique `(farm_id, id)` tenant-safe parent key                                                                       |
| UNIQUE INDEX | `alerts_user_id_dedupe_key_key`                   | `alerts`                     | Unique `(user_id, dedupe_key)`; one alert per recipient per dedupe key                                              |
| TRIGGER      | `trg_audit_log_no_update`                         | `audit_log`                  | `BEFORE UPDATE` calls `prevent_modification()`; audit log is append-only                                            |
| TRIGGER      | `trg_audit_log_no_delete`                         | `audit_log`                  | `BEFORE DELETE` calls `prevent_modification()`; audit log is append-only                                            |
| TRIGGER      | `trg_production_check_animal_batch`               | `production`                 | `BEFORE INSERT/UPDATE`: `animal_id` must belong to the same `animal_batch_id` and farm                              |
| TRIGGER      | `trg_stock_movements_no_update`                   | `stock_movements`            | `BEFORE UPDATE` calls `prevent_modification()`; stock ledger is append-only                                         |
| TRIGGER      | `trg_stock_movements_no_delete`                   | `stock_movements`            | `BEFORE DELETE` calls `prevent_modification()`; stock ledger is append-only                                         |
| TRIGGER      | `trg_activities_check_animal_batch`               | `activities`                 | `BEFORE INSERT/UPDATE`: `animal_id` requires `animal_batch_id` and the animal must belong to that batch/farm        |
| TRIGGER      | `trg_health_records_check_animal_batch`           | `health_records`             | `BEFORE INSERT/UPDATE`: `animal_id` must belong to the same `animal_batch_id` and farm                              |
| TRIGGER      | `trg_expense_allocations_check_sign`              | `expense_allocations`        | `BEFORE INSERT/UPDATE`: allocation amount sign must match its parent expense amount                                 |
| TRIGGER      | `trg_expense_allocations_check_total`             | `expense_allocations`        | Deferred `AFTER INSERT/UPDATE`: at commit, if allocations exist their sum must equal the expense amount             |
| TRIGGER      | `trg_expenses_check_allocation_total`             | `expenses`                   | Deferred `AFTER INSERT/UPDATE`: at commit, if allocations exist their sum must equal the expense amount             |
| TRIGGER      | `trg_expenses_no_update`                          | `expenses`                   | `BEFORE UPDATE` calls `prevent_modification()`; expense ledger is append-only                                       |
| TRIGGER      | `trg_expenses_no_delete`                          | `expenses`                   | `BEFORE DELETE` calls `prevent_modification()`; expense ledger is append-only                                       |
| TRIGGER      | `trg_expense_allocations_no_update`               | `expense_allocations`        | `BEFORE UPDATE` calls `prevent_modification()`; allocations are append-only                                         |
| TRIGGER      | `trg_expense_allocations_no_delete`               | `expense_allocations`        | `BEFORE DELETE` calls `prevent_modification()`; allocations are append-only                                         |
| TRIGGER      | `trg_sales_no_update`                             | `sales`                      | `BEFORE UPDATE` calls `prevent_modification()`; sales ledger is append-only                                         |
| TRIGGER      | `trg_sales_no_delete`                             | `sales`                      | `BEFORE DELETE` calls `prevent_modification()`; sales ledger is append-only                                         |
| TRIGGER      | `trg_expenses_check_reversal`                     | `expenses`                   | `BEFORE INSERT/UPDATE`: a reversal must negate the original amount exactly; reversals of reversals are forbidden    |
| TRIGGER      | `trg_sales_check_reversal`                        | `sales`                      | `BEFORE INSERT/UPDATE`: a reversal must negate the original quantity and total exactly; reversal-of-reversal denied |

## Seeding

The development seed is configured through `prisma.config.mjs` (`migrations.seed`) and can be run with:

```bash
npm run db:seed          # runs tsx --env-file=.env prisma/seed.ts
npx prisma db seed       # uses the configured Prisma seed command
```

`prisma/seed.ts` exports `runSeed()` so the same logic is exercised by integration tests.

What `db:seed` **does**:

- Refuses to run when `NODE_ENV=production` (exits with code 1 and a clear message).
- Idempotently creates one farm named **Demo Farm (Ghana)** with `region = "Ashanti"`, `currency = "GHS"`, and `timezone = "Africa/Accra"` if it does not already exist.
- Calls `bootstrapFarmDefaults(tx, farmId)` inside a tenant-scoped transaction to copy the default reference data into that farm:
  - 8 expense categories, including the system category **Labour** (`is_system = true`).
  - 2 sample vaccination templates (broiler and layer) marked `is_sample = true` with the description "Sample schedule. Confirm with a vet before use." and 13 items total (broiler 5, layer 8).
- Skips existing categories and templates by name case-insensitively; it never duplicates or overwrites them. Running the seed twice changes nothing on the second run and logs that everything was skipped.
- Logs what was created or skipped through plain console output.

What `db:seed` **does not** do:

- It does not create users, password hashes/Argon2 credentials, invitations, tasks, stock, animals, crops, expenses, sales, alerts, or any other operational or demo business data.
- It does not modify or reset existing data or schema; migrations are handled separately by `prisma migrate`.
- It does not run in production.

**Demo users and demo operational data arrive in later phases.** Phase 3 registration will call `bootstrapFarmDefaults` for newly registered farms, so every new farm receives its own copy of the default categories and sample vaccination templates. The vaccination schedules are sample data only and must be confirmed with a veterinarian before use (PRD section 14).

## Money and rounding

- **Money** amounts are stored as PostgreSQL `DECIMAL` / Prisma `Decimal` (never floating point) and rounded **half-up to 2 decimal places** (`0.005` rounds to `0.01`). Money columns use `Decimal(14,2)` (`total_cost`, `amount`, `total_amount`) or `Decimal(12,2)` (`unit_price`).
- **Average cost** and unit costs are kept at **4 decimal places** (`Decimal(14,4)`) so weighted-average calculations do not lose precision between stock movements.
- **Quantities** are kept at **3 decimal places** (`Decimal(12,3)`) for production, inventory balances, stock movement deltas, and sales quantities.
- Service-layer calculations perform arithmetic with Prisma `Decimal` and apply the rounding rules above before storing values; database `CHECK` constraints enforce non-negative costs/quantities and valid signs on ledger rows.
