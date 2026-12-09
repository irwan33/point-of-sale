ALTER TABLE "oauth_transactions" ADD COLUMN "browser_hash" VARCHAR(64);

ALTER TABLE "registration_drafts"
  ADD COLUMN "state_hash" VARCHAR(64),
  ADD COLUMN "consumed_at" TIMESTAMPTZ(3),
  ADD COLUMN "tenant_id" UUID;

CREATE UNIQUE INDEX "registration_drafts_state_hash_key" ON "registration_drafts"("state_hash");
CREATE INDEX "registration_drafts_consumed_at_idx" ON "registration_drafts"("consumed_at");
CREATE INDEX "registration_drafts_tenant_id_idx" ON "registration_drafts"("tenant_id");
