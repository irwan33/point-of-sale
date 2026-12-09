-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN "payment_methods" JSONB NOT NULL DEFAULT '{"CASH":true,"QRIS":true,"CARD":true,"UNPAID":true}'::jsonb;
