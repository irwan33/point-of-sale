CREATE TABLE "registration_drafts" (
  "id" UUID NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "google_sub" VARCHAR(255),
  "data" JSONB,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "registration_drafts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "registration_drafts_expires_at_idx" ON "registration_drafts"("expires_at");
