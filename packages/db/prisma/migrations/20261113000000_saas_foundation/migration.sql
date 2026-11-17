-- CreateEnum
CREATE TYPE "TenantStatus" AS ENUM ('TRIAL', 'ACTIVE', 'OVERDUE', 'SUSPENDED', 'TERMINATED');

-- CreateEnum
CREATE TYPE "AdminRole" AS ENUM ('ADMIN', 'FINANCE', 'SUPPORT');

-- CreateEnum
CREATE TYPE "RefreshTokenType" AS ENUM ('ADMIN', 'STAFF');

-- CreateEnum
CREATE TYPE "ScheduledPlanChangeStatus" AS ENUM ('PENDING', 'APPLIED', 'FAILED', 'CANCELLED');

-- AlterTable
ALTER TABLE "audit_logs" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "channel_syncs" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "holidays" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "ingredient_units" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "ingredients" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "modifier_effects" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "modifiers" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "order_ingredients" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "order_item_modifiers" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "order_sequences" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "order_status_history" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "product_channels" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "product_modifiers" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "receipt_settings" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "recipe_items" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "service_requests" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "staff" ADD COLUMN     "failed_pin_attempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "locked_until" TIMESTAMPTZ(3),
ADD COLUMN     "must_change_pin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pin_updated_at" TIMESTAMPTZ(3),
ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "stock_movements" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "store_hours" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "stores" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "table_sessions" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "table_tokens" ADD COLUMN     "tenant_id" UUID;

-- AlterTable
ALTER TABLE "tables" ADD COLUMN     "tenant_id" UUID;

-- CreateTable
CREATE TABLE "tenants" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "slug" VARCHAR(30) NOT NULL,
    "owner_name" VARCHAR(80) NOT NULL DEFAULT '',
    "status" "TenantStatus" NOT NULL DEFAULT 'TRIAL',
    "trial_ends_at" TIMESTAMPTZ(3),
    "subscription_ends_at" TIMESTAMPTZ(3),
    "suspended_at" TIMESTAMPTZ(3),
    "terminated_at" TIMESTAMPTZ(3),
    "delete_after" TIMESTAMPTZ(3),
    "notes" VARCHAR(2000) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- Backfill tenant pertama untuk seluruh data POS yang sudah ada
INSERT INTO "tenants" (
    "id", "name", "slug", "owner_name", "status",
    "trial_ends_at", "subscription_ends_at", "notes", "created_at", "updated_at"
) VALUES (
    '00000000-0000-0000-0000-000000000001', 'Kopi Sore', 'kopisore', 'Pemilik', 'ACTIVE',
    NULL, CURRENT_TIMESTAMP + INTERVAL '30 days', '', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
);

UPDATE "audit_logs" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "categories" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "channel_syncs" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "holidays" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "ingredient_units" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "ingredients" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "modifier_effects" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "modifiers" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "order_ingredients" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "order_item_modifiers" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "order_items" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "order_sequences" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "order_status_history" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "orders" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "payments" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "product_channels" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "product_modifiers" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "products" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "receipt_settings" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "recipe_items" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "service_requests" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "stock_movements" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "store_hours" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "store_settings" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "table_sessions" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "table_tokens" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "tables" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;

UPDATE "stores" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;
UPDATE "staff" SET "tenant_id" = '00000000-0000-0000-0000-000000000001' WHERE "tenant_id" IS NULL;

ALTER TABLE "stores" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "staff" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "audit_logs" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "categories" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "channel_syncs" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "holidays" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "ingredient_units" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "ingredients" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "modifier_effects" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "modifiers" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "order_ingredients" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "order_item_modifiers" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "order_items" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "order_sequences" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "order_status_history" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "orders" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "payments" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "product_channels" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "product_modifiers" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "products" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "receipt_settings" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "recipe_items" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "service_requests" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "stock_movements" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "store_hours" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "store_settings" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "table_sessions" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "table_tokens" ALTER COLUMN "tenant_id" SET NOT NULL;
ALTER TABLE "tables" ALTER COLUMN "tenant_id" SET NOT NULL;

-- CreateTable
CREATE TABLE "plans" (
    "id" UUID NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "price" DECIMAL(12,2) NOT NULL,
    "max_outlets" INTEGER NOT NULL,
    "max_staff" INTEGER,
    "max_products" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "features" (
    "id" UUID NOT NULL,
    "code" VARCHAR(40) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(200) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "features_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_features" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "feature_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "plan_features_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "current_period_start" TIMESTAMPTZ(3) NOT NULL,
    "current_period_end" TIMESTAMPTZ(3) NOT NULL,
    "cancel_at_period_end" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(160) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "role" "AdminRole" NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "type" "RefreshTokenType" NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "replaced_by_token_hash" VARCHAR(64),
    "user_agent" VARCHAR(300),
    "ip" VARCHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scheduled_plan_changes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "from_plan_id" UUID NOT NULL,
    "to_plan_id" UUID NOT NULL,
    "effective_at" TIMESTAMPTZ(3) NOT NULL,
    "status" "ScheduledPlanChangeStatus" NOT NULL DEFAULT 'PENDING',
    "failure_reason" VARCHAR(1000),
    "violation_details" JSONB,
    "notified_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "scheduled_plan_changes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" UUID NOT NULL,
    "tenant_id" UUID,
    "actor_admin_id" UUID,
    "actor_name" VARCHAR(80) NOT NULL,
    "action" VARCHAR(200) NOT NULL,
    "entity_type" VARCHAR(60) NOT NULL,
    "entity_id" VARCHAR(64),
    "before" JSONB,
    "after" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");

-- CreateIndex
CREATE INDEX "tenants_status_idx" ON "tenants"("status");

-- CreateIndex
CREATE UNIQUE INDEX "plans_code_key" ON "plans"("code");

-- CreateIndex
CREATE UNIQUE INDEX "features_code_key" ON "features"("code");

-- CreateIndex
CREATE UNIQUE INDEX "plan_features_plan_id_feature_id_key" ON "plan_features"("plan_id", "feature_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_tenant_id_key" ON "subscriptions"("tenant_id");

-- CreateIndex
CREATE INDEX "subscriptions_plan_id_idx" ON "subscriptions"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_type_idx" ON "refresh_tokens"("user_id", "type");

-- CreateIndex
CREATE INDEX "refresh_tokens_expires_at_idx" ON "refresh_tokens"("expires_at");

-- CreateIndex
CREATE INDEX "scheduled_plan_changes_tenant_id_status_idx" ON "scheduled_plan_changes"("tenant_id", "status");

-- CreateIndex
CREATE INDEX "scheduled_plan_changes_effective_at_idx" ON "scheduled_plan_changes"("effective_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_tenant_id_created_at_idx" ON "admin_audit_logs"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "admin_audit_logs_actor_admin_id_created_at_idx" ON "admin_audit_logs"("actor_admin_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_logs_tenant_id_idx" ON "audit_logs"("tenant_id");

-- CreateIndex
CREATE INDEX "categories_tenant_id_idx" ON "categories"("tenant_id");

-- CreateIndex
CREATE INDEX "channel_syncs_tenant_id_idx" ON "channel_syncs"("tenant_id");

-- CreateIndex
CREATE INDEX "holidays_tenant_id_idx" ON "holidays"("tenant_id");

-- CreateIndex
CREATE INDEX "ingredient_units_tenant_id_idx" ON "ingredient_units"("tenant_id");

-- CreateIndex
CREATE INDEX "ingredients_tenant_id_idx" ON "ingredients"("tenant_id");

-- CreateIndex
CREATE INDEX "modifier_effects_tenant_id_idx" ON "modifier_effects"("tenant_id");

-- CreateIndex
CREATE INDEX "modifiers_tenant_id_idx" ON "modifiers"("tenant_id");

-- CreateIndex
CREATE INDEX "order_ingredients_tenant_id_idx" ON "order_ingredients"("tenant_id");

-- CreateIndex
CREATE INDEX "order_item_modifiers_tenant_id_idx" ON "order_item_modifiers"("tenant_id");

-- CreateIndex
CREATE INDEX "order_items_tenant_id_idx" ON "order_items"("tenant_id");

-- CreateIndex
CREATE INDEX "order_sequences_tenant_id_idx" ON "order_sequences"("tenant_id");

-- CreateIndex
CREATE INDEX "order_status_history_tenant_id_idx" ON "order_status_history"("tenant_id");

-- CreateIndex
CREATE INDEX "orders_tenant_id_idx" ON "orders"("tenant_id");

-- CreateIndex
CREATE INDEX "payments_tenant_id_idx" ON "payments"("tenant_id");

-- CreateIndex
CREATE INDEX "product_channels_tenant_id_idx" ON "product_channels"("tenant_id");

-- CreateIndex
CREATE INDEX "product_modifiers_tenant_id_idx" ON "product_modifiers"("tenant_id");

-- CreateIndex
CREATE INDEX "products_tenant_id_idx" ON "products"("tenant_id");

-- CreateIndex
CREATE INDEX "receipt_settings_tenant_id_idx" ON "receipt_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "recipe_items_tenant_id_idx" ON "recipe_items"("tenant_id");

-- CreateIndex
CREATE INDEX "service_requests_tenant_id_idx" ON "service_requests"("tenant_id");

-- CreateIndex
CREATE INDEX "staff_tenant_id_idx" ON "staff"("tenant_id");

-- CreateIndex
CREATE INDEX "stock_movements_tenant_id_idx" ON "stock_movements"("tenant_id");

-- CreateIndex
CREATE INDEX "store_hours_tenant_id_idx" ON "store_hours"("tenant_id");

-- CreateIndex
CREATE INDEX "store_settings_tenant_id_idx" ON "store_settings"("tenant_id");

-- CreateIndex
CREATE INDEX "stores_tenant_id_idx" ON "stores"("tenant_id");

-- CreateIndex
CREATE INDEX "table_sessions_tenant_id_idx" ON "table_sessions"("tenant_id");

-- CreateIndex
CREATE INDEX "table_tokens_tenant_id_idx" ON "table_tokens"("tenant_id");

-- CreateIndex
CREATE INDEX "tables_tenant_id_idx" ON "tables"("tenant_id");

-- AddForeignKey
ALTER TABLE "stores" ADD CONSTRAINT "stores_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff" ADD CONSTRAINT "staff_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_features" ADD CONSTRAINT "plan_features_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_features" ADD CONSTRAINT "plan_features_feature_id_fkey" FOREIGN KEY ("feature_id") REFERENCES "features"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_plan_changes" ADD CONSTRAINT "scheduled_plan_changes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_plan_changes" ADD CONSTRAINT "scheduled_plan_changes_from_plan_id_fkey" FOREIGN KEY ("from_plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scheduled_plan_changes" ADD CONSTRAINT "scheduled_plan_changes_to_plan_id_fkey" FOREIGN KEY ("to_plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_actor_admin_id_fkey" FOREIGN KEY ("actor_admin_id") REFERENCES "admin_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Row Level Security: lapis kedua isolasi tenant.
-- Runtime tenant harus memakai role non-superuser dan mengisi app.tenant_id
-- lewat set_config('app.tenant_id', <uuid>, true) di dalam transaksi.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_self ON "tenants";
CREATE POLICY tenant_self ON "tenants"
  FOR ALL
  USING ("id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("id" = current_setting('app.tenant_id', true)::uuid);

DO $$
DECLARE
  t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY['audit_logs', 'categories', 'channel_syncs', 'holidays', 'ingredient_units', 'ingredients', 'modifier_effects', 'modifiers', 'order_ingredients', 'order_item_modifiers', 'order_items', 'order_sequences', 'order_status_history', 'orders', 'payments', 'product_channels', 'product_modifiers', 'products', 'receipt_settings', 'recipe_items', 'scheduled_plan_changes', 'service_requests', 'staff', 'stock_movements', 'stores', 'store_hours', 'store_settings', 'subscriptions', 'table_sessions', 'table_tokens', 'tables']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true)::uuid)',
      t
    );
  END LOOP;
END $$;
