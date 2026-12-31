-- Nomor meja yang diketik kasir untuk dine-in (teks bebas); hanya menambah kolom dan indeks.
ALTER TABLE `orders` ADD COLUMN `table_label` VARCHAR(16) NULL;
CREATE INDEX `orders_store_id_table_label_idx` ON `orders`(`store_id`, `table_label`);
