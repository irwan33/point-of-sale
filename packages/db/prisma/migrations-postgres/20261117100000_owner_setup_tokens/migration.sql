ALTER TABLE "staff"
  ADD COLUMN "setup_token_hash" VARCHAR(128),
  ADD COLUMN "setup_token_expires_at" TIMESTAMPTZ(3);

CREATE INDEX "staff_setup_token_hash_idx" ON "staff"("setup_token_hash");
