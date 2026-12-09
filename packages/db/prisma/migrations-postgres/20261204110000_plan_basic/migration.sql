-- Paket BASIC (keputusan K1/K4, 2026-12-04): Rp50.000 per usaha, satu outlet, staf/produk tanpa batas,
-- hanya fitur KDS. Nilai sama dengan PLAN_CATALOG di packages/shared. Tidak ada tenant yang dipindah.
INSERT INTO "plans" ("id", "code", "name", "price", "max_outlets", "max_staff", "max_products", "is_active", "sort_order", "updated_at")
VALUES (gen_random_uuid(), 'BASIC', 'Basic', 50000, 1, NULL, NULL, true, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "plan_features" ("id", "plan_id", "feature_id", "enabled", "updated_at")
SELECT gen_random_uuid(), p."id", f."id", true, CURRENT_TIMESTAMP
FROM "plans" p CROSS JOIN "features" f
WHERE p."code" = 'BASIC' AND f."code" = 'kds'
ON CONFLICT ("plan_id", "feature_id") DO NOTHING;
