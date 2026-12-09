-- Nomor pesanan dihitung per outlet (order_sequences per store + channel) dan dimulai dari 1 untuk setiap usaha baru,
-- jadi keunikan global membuat pesanan pertama usaha kedua selalu bentrok. Unik per outlet.
DROP INDEX "orders_order_no_key";
CREATE UNIQUE INDEX "orders_store_id_order_no_key" ON "orders"("store_id", "order_no");
