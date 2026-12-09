-- Paket "Per Usaha" untuk pendaftaran mandiri: Rp50.000 per usaha, semua fitur, tanpa batas staf/produk
-- (outlet 100 = batas tertinggi editor paket admin). Seed menyelaraskan nilai yang sama.
INSERT INTO "plans" ("id", "code", "name", "price", "max_outlets", "max_staff", "max_products", "is_active", "sort_order", "updated_at")
VALUES (gen_random_uuid(), 'USAHA', 'Per Usaha', 50000, 100, NULL, NULL, true, 0, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "plan_features" ("id", "plan_id", "feature_id", "enabled", "updated_at")
SELECT gen_random_uuid(), p."id", f."id", true, CURRENT_TIMESTAMP
FROM "plans" p CROSS JOIN "features" f
WHERE p."code" = 'USAHA' AND f."code" IN ('hpp', 'qr', 'kds', 'web', 'crm', 'exp')
ON CONFLICT ("plan_id", "feature_id") DO NOTHING;
