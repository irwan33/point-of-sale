-- Email akun dinormalisasi (huruf kecil, trim) dan unik untuk semua identitas, tidak hanya yang berpassword.
UPDATE "account_identities" SET "email" = lower(trim("email")) WHERE "email" <> lower(trim("email"));
DROP INDEX IF EXISTS "account_identities_password_email_key";
CREATE UNIQUE INDEX "account_identities_email_key" ON "account_identities"("email");
ALTER TABLE "account_identities" ADD CONSTRAINT "account_identities_email_lowercase_check" CHECK ("email" = lower("email"));
