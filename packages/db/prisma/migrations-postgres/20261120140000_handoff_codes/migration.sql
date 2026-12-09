CREATE TABLE "handoff_codes" (
  "id" UUID NOT NULL,
  "code_hash" VARCHAR(64) NOT NULL,
  "identity_id" UUID NOT NULL,
  "staff_id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "tenant_slug" VARCHAR(63) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "handoff_codes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "handoff_codes_code_hash_key" ON "handoff_codes"("code_hash");
CREATE INDEX "handoff_codes_expires_at_idx" ON "handoff_codes"("expires_at");
