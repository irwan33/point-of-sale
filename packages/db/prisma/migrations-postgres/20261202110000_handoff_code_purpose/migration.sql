-- TENANT_LOGIN: pusat -> subdomain tenant (membuat sesi). TENANT_SWITCH: subdomain tenant -> pusat (membuka pemilih usaha).
ALTER TABLE "handoff_codes" ADD COLUMN "purpose" VARCHAR(20) NOT NULL DEFAULT 'TENANT_LOGIN';
