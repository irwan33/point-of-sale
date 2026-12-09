ALTER TABLE "registration_drafts" ADD COLUMN "token_hash" VARCHAR(64);
UPDATE "registration_drafts" SET "token_hash" = md5(random()::text || clock_timestamp()::text) WHERE "token_hash" IS NULL;
ALTER TABLE "registration_drafts" ALTER COLUMN "token_hash" SET NOT NULL;
CREATE UNIQUE INDEX "registration_drafts_token_hash_key" ON "registration_drafts"("token_hash");

CREATE TABLE "consent_records" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "identity_id" UUID NOT NULL,
  "consent_version" VARCHAR(40) NOT NULL,
  "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "consent_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "consent_records_tenant_id_idx" ON "consent_records"("tenant_id");
ALTER TABLE "consent_records" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "consent_records"
  USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
