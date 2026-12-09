-- Kode verifikasi 6 digit (docs/login-email.md): hanya HMAC kode yang disimpan; semua penghitung dan jeda di tabel ini.
CREATE TABLE "verification_codes" (
  "id" UUID NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "purpose" VARCHAR(20) NOT NULL,
  "code_hmac" VARCHAR(64) NOT NULL,
  "challenge_hash" VARCHAR(64) NOT NULL,
  "ip" VARCHAR(64) NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "verification_codes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "verification_codes_purpose_check" CHECK ("purpose" IN ('REGISTER', 'LOGIN', 'RESET', 'VERIFY_EMAIL')),
  CONSTRAINT "verification_codes_email_lowercase_check" CHECK ("email" = lower("email"))
);
CREATE UNIQUE INDEX "verification_codes_challenge_hash_key" ON "verification_codes"("challenge_hash");
CREATE INDEX "verification_codes_email_created_at_idx" ON "verification_codes"("email", "created_at");
CREATE INDEX "verification_codes_ip_created_at_idx" ON "verification_codes"("ip", "created_at");
CREATE INDEX "verification_codes_expires_at_idx" ON "verification_codes"("expires_at");
