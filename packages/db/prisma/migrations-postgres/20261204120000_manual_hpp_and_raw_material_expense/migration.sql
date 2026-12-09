-- HPP manual per produk (keputusan K3, 2026-12-04): Rupiah bulat, boleh kosong, tidak negatif.
ALTER TABLE "products" ADD COLUMN "cost_price" INTEGER;
ALTER TABLE "products" ADD CONSTRAINT "products_cost_price_nonnegative" CHECK ("cost_price" IS NULL OR "cost_price" >= 0);

-- Kategori biaya belanja bahan untuk BASIC (K4): masuk Arus Kas, tidak masuk Laba Rugi.
ALTER TYPE "ExpenseCategory" ADD VALUE 'BELANJA_BAHAN';
