-- Ekspor lengkap (JSON seluruh data) tidak ada di BASIC (K4). Semua paket selain BASIC mendapatkannya,
-- jadi tidak ada tenant lama yang kehilangan akses.
INSERT INTO "features" ("id", "code", "name", "description", "updated_at")
VALUES (gen_random_uuid(), 'backup', 'Ekspor lengkap', 'Ekspor seluruh data usaha (JSON).', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "plan_features" ("id", "plan_id", "feature_id", "enabled", "updated_at")
SELECT gen_random_uuid(), p."id", f."id", true, CURRENT_TIMESTAMP
FROM "plans" p CROSS JOIN "features" f
WHERE p."code" <> 'BASIC' AND f."code" = 'backup'
ON CONFLICT ("plan_id", "feature_id") DO NOTHING;
