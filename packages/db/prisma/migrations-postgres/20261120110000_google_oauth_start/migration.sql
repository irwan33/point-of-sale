CREATE TABLE "oauth_transactions" (
  "id" UUID NOT NULL,
  "state_hash" VARCHAR(64) NOT NULL,
  "nonce" VARCHAR(128) NOT NULL,
  "mode" VARCHAR(20) NOT NULL,
  "tenant_slug" VARCHAR(63),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "oauth_transactions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "oauth_transactions_state_hash_key" ON "oauth_transactions"("state_hash");
CREATE INDEX "oauth_transactions_expires_at_idx" ON "oauth_transactions"("expires_at");

CREATE TABLE "auth_events" (
  "id" UUID NOT NULL,
  "event_type" VARCHAR(80) NOT NULL,
  "outcome" VARCHAR(20) NOT NULL,
  "tenant_slug" VARCHAR(63),
  "identity_id" UUID,
  "staff_id" UUID,
  "metadata" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "auth_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "auth_events_created_at_idx" ON "auth_events"("created_at");
