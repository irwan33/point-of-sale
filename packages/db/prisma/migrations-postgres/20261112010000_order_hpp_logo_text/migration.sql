-- AlterTable
ALTER TABLE "stores" ALTER COLUMN "logo_url" SET DATA TYPE TEXT;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN "hpp_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;
