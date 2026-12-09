CREATE TABLE "google_identities" (
  "id" UUID NOT NULL,
  "google_sub" VARCHAR(255) NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "email_verified" BOOLEAN NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_login_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "google_identities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "google_identities_google_sub_key" ON "google_identities"("google_sub");

CREATE TABLE "staff_google_identities" (
  "id" UUID NOT NULL,
  "tenant_id" UUID NOT NULL,
  "staff_id" UUID NOT NULL,
  "identity_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "staff_google_identities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "staff_google_identities_identity_id_staff_id_key" ON "staff_google_identities"("identity_id", "staff_id");
CREATE INDEX "staff_google_identities_tenant_id_idx" ON "staff_google_identities"("tenant_id");
CREATE INDEX "staff_google_identities_staff_id_idx" ON "staff_google_identities"("staff_id");
ALTER TABLE "staff_google_identities" ADD CONSTRAINT "staff_google_identities_staff_id_fkey" FOREIGN KEY ("staff_id") REFERENCES "staff"("id") ON DELETE CASCADE;
ALTER TABLE "staff_google_identities" ADD CONSTRAINT "staff_google_identities_identity_id_fkey" FOREIGN KEY ("identity_id") REFERENCES "google_identities"("id") ON DELETE CASCADE;
ALTER TABLE "staff_google_identities" ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "staff_google_identities"
  USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
  WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
