-- Kode fitur baru untuk modul yang sebelumnya tidak dikunci (keputusan K2, 2026-12-04).
-- Semua paket yang sudah ada mendapat semua kode baru, jadi tidak ada tenant yang kehilangan akses;
-- hanya paket BASIC (migrasi berikutnya) yang tidak memilikinya. Nama/deskripsi sama dengan FEATURE_CATALOG.
INSERT INTO "features" ("id", "code", "name", "description", "updated_at")
VALUES
  (gen_random_uuid(), 'inv', 'Inventori & stok', 'Bahan baku, stok masuk, opname, dan riwayat stok.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'mod', 'Modifier menu', 'Pilihan tambahan dan pengganti pada menu.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'bal', 'Neraca', 'Laporan posisi keuangan dan saldo kas.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'cash', 'Hitung kas', 'Hitung kas fisik dan penyesuaian selisih.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'close', 'Tutup periode', 'Mengunci transaksi bulan yang sudah ditutup.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'buy', 'Pembelian & supplier', 'Pembelian, utang, dan pembayaran supplier.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'asset', 'Aset tetap', 'Aset tetap dan penyusutan.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'loan', 'Pinjaman', 'Pinjaman, angsuran, dan bunga.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'equity', 'Modal pemilik', 'Setoran modal dan prive.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'audit', 'Jejak audit', 'Riwayat perubahan data oleh staf.', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'multi', 'Multi-usaha', 'Omset semua usaha dan tambah usaha.', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "plan_features" ("id", "plan_id", "feature_id", "enabled", "updated_at")
SELECT gen_random_uuid(), p."id", f."id", true, CURRENT_TIMESTAMP
FROM "plans" p CROSS JOIN "features" f
WHERE f."code" IN ('inv', 'mod', 'bal', 'cash', 'close', 'buy', 'asset', 'loan', 'equity', 'audit', 'multi')
ON CONFLICT ("plan_id", "feature_id") DO NOTHING;
