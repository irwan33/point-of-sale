-- CreateEnum
CREATE TYPE "OwnerEquityType" AS ENUM ('SETORAN_TUNAI', 'SETORAN_PERSEDIAAN_AWAL', 'PRIVE');

-- CreateEnum
CREATE TYPE "OwnerEquityPaymentMethod" AS ENUM ('CASH', 'TRANSFER', 'LAINNYA');

-- CreateTable
CREATE TABLE "owner_equity_entries" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "type" "OwnerEquityType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_method" "OwnerEquityPaymentMethod" NOT NULL,
    "description" VARCHAR(200) NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "voided_at" TIMESTAMPTZ(3),
    "voided_by_id" UUID,
    "void_reason" VARCHAR(500),

    CONSTRAINT "owner_equity_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_refunds" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" "PurchasePaymentMethod" NOT NULL,
    "created_by_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "purchase_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "owner_equity_entries_tenant_id_date_type_idx" ON "owner_equity_entries"("tenant_id", "date", "type");

-- CreateIndex
CREATE INDEX "purchase_refunds_tenant_id_date_idx" ON "purchase_refunds"("tenant_id", "date");

-- CreateIndex
CREATE INDEX "purchase_refunds_purchase_id_idx" ON "purchase_refunds"("purchase_id");

-- AddForeignKey
ALTER TABLE "owner_equity_entries" ADD CONSTRAINT "owner_equity_entries_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_equity_entries" ADD CONSTRAINT "owner_equity_entries_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "owner_equity_entries" ADD CONSTRAINT "owner_equity_entries_voided_by_id_fkey" FOREIGN KEY ("voided_by_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_refunds" ADD CONSTRAINT "purchase_refunds_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_refunds" ADD CONSTRAINT "purchase_refunds_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_refunds" ADD CONSTRAINT "purchase_refunds_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


DO $$
DECLARE
  t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY['owner_equity_entries', 'purchase_refunds']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I FOR ALL USING (tenant_id = current_setting(''app.tenant_id'', true)::uuid) WITH CHECK (tenant_id = current_setting(''app.tenant_id'', true)::uuid)',
      t
    );
  END LOOP;
END $$;
