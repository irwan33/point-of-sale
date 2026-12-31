-- Foto QRIS toko untuk layar pembayaran (data URL PNG/JPG/WebP); hanya menambah kolom.
ALTER TABLE `store_settings` ADD COLUMN `qris_image_url` MEDIUMTEXT NULL;
