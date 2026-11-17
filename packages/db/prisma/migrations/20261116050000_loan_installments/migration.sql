-- CreateEnum
CREATE TYPE "LoanInstallmentMethod" AS ENUM ('ANUITAS', 'POKOK_TETAP');

-- CreateEnum
CREATE TYPE "LoanInstallmentStatus" AS ENUM ('SCHEDULED', 'PAID', 'VOID');

-- AlterTable
ALTER TABLE "loan_payments" ADD COLUMN     "installment_id" UUID,
ADD COLUMN     "variance_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "loans" ADD COLUMN     "accrue_interest" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "installment_method" "LoanInstallmentMethod" NOT NULL DEFAULT 'POKOK_TETAP';

-- CreateTable
CREATE TABLE "loan_installments" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "loan_id" UUID NOT NULL,
    "due_date" DATE NOT NULL,
    "principal_amount" DECIMAL(14,2) NOT NULL,
    "interest_amount" DECIMAL(14,2) NOT NULL,
    "status" "LoanInstallmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "loan_installments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "loan_installments_tenant_id_due_date_status_idx" ON "loan_installments"("tenant_id", "due_date", "status");

-- CreateIndex
CREATE INDEX "loan_installments_loan_id_idx" ON "loan_installments"("loan_id");

-- AddForeignKey
ALTER TABLE "loan_payments" ADD CONSTRAINT "loan_payments_installment_id_fkey" FOREIGN KEY ("installment_id") REFERENCES "loan_installments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_installments" ADD CONSTRAINT "loan_installments_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "loan_installments" ADD CONSTRAINT "loan_installments_loan_id_fkey" FOREIGN KEY ("loan_id") REFERENCES "loans"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "loan_installments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "loan_installments" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "loan_installments";
CREATE POLICY tenant_isolation ON "loan_installments"
  FOR ALL
  USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
