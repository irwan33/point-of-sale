-- Identitas akun (tabel google_identities) kini boleh tanpa Google: kredensial username/email + password
-- melekat pada identitas yang sama, jadi pengguna Google yang menambah password tidak membuat akun ganda.
ALTER TABLE "google_identities" ALTER COLUMN "google_sub" DROP NOT NULL;
ALTER TABLE "google_identities"
  ADD COLUMN "username" VARCHAR(40),
  ADD COLUMN "password_hash" VARCHAR(255),
  ADD COLUMN "password_updated_at" TIMESTAMPTZ(3),
  ADD COLUMN "failed_password_attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "password_locked_until" TIMESTAMPTZ(3);
ALTER TABLE "google_identities" ADD CONSTRAINT "google_identities_username_format_check"
  CHECK ("username" IS NULL OR "username" ~ '^[a-z0-9][a-z0-9._-]{2,39}$');
CREATE UNIQUE INDEX "google_identities_username_key" ON "google_identities"("username");
-- Login dengan email hanya untuk identitas berpassword; email tersebut harus unik di antara mereka.
CREATE UNIQUE INDEX "google_identities_password_email_key" ON "google_identities"(lower("email")) WHERE "password_hash" IS NOT NULL;

CREATE TABLE "account_tokens" (
  "id" UUID NOT NULL,
  "identity_id" UUID NOT NULL,
  "purpose" VARCHAR(20) NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_tokens_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_tokens_purpose_check" CHECK ("purpose" IN ('PASSWORD_RESET', 'EMAIL_VERIFY'))
);
CREATE UNIQUE INDEX "account_tokens_token_hash_key" ON "account_tokens"("token_hash");
CREATE INDEX "account_tokens_identity_id_idx" ON "account_tokens"("identity_id");
CREATE INDEX "account_tokens_expires_at_idx" ON "account_tokens"("expires_at");
ALTER TABLE "account_tokens" ADD CONSTRAINT "account_tokens_identity_id_fkey"
  FOREIGN KEY ("identity_id") REFERENCES "google_identities"("id") ON DELETE CASCADE ON UPDATE CASCADE;
