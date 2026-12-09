ALTER TABLE "staff"
  ADD COLUMN "session_version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "email" VARCHAR(200),
  ADD COLUMN "email_verified_at" TIMESTAMPTZ(3);

ALTER TABLE "staff" ADD CONSTRAINT "staff_email_lowercase_check" CHECK ("email" IS NULL OR "email" = lower("email"));
CREATE UNIQUE INDEX "staff_tenant_id_email_key" ON "staff"("tenant_id", lower("email")) WHERE "email" IS NOT NULL AND "email" <> '';

ALTER TABLE "oauth_transactions" ADD COLUMN "invitation_hash" VARCHAR(64);

CREATE UNIQUE INDEX "staff_google_identities_staff_id_key" ON "staff_google_identities"("staff_id");

CREATE TABLE "staff_invitations" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "staff_id" UUID NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "role" "StaffRole" NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "created_by_staff_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "revoked_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_invitations_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "staff_invitations_token_hash_key" ON "staff_invitations"("token_hash");
CREATE INDEX "staff_invitations_tenant_id_idx" ON "staff_invitations"("tenant_id");
CREATE INDEX "staff_invitations_staff_id_idx" ON "staff_invitations"("staff_id");
ALTER TABLE "staff_invitations" ADD CONSTRAINT "staff_invitations_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE;
ALTER TABLE "staff_invitations" ADD CONSTRAINT "staff_invitations_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE;
ALTER TABLE "staff_invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_invitations"
  USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
