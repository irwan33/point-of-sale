-- CreateTable
CREATE TABLE "period_closes" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "year_month" VARCHAR(7) NOT NULL,
    "closed_by_id" UUID,
    "closed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" VARCHAR(500) NOT NULL DEFAULT '',
    "reopened_at" TIMESTAMPTZ(3),
    "reopened_by_id" UUID,
    "reopen_reason" VARCHAR(500),

    CONSTRAINT "period_closes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "period_closes_tenant_id_year_month_idx" ON "period_closes"("tenant_id", "year_month");

-- CreateIndex
CREATE UNIQUE INDEX "period_closes_tenant_id_year_month_key" ON "period_closes"("tenant_id", "year_month");

-- AddForeignKey
ALTER TABLE "period_closes" ADD CONSTRAINT "period_closes_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "period_closes" ADD CONSTRAINT "period_closes_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "period_closes" ADD CONSTRAINT "period_closes_reopened_by_id_fkey" FOREIGN KEY ("reopened_by_id") REFERENCES "staff"("id") ON DELETE SET NULL ON UPDATE CASCADE;


ALTER TABLE "period_closes" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "period_closes" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "period_closes";
CREATE POLICY tenant_isolation ON "period_closes"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
