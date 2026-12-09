-- Token CAPTCHA yang sudah dipakai (hash SHA-256): sekali pakai lintas instance; dibersihkan setelah kedaluwarsa.
CREATE TABLE "captcha_redemptions" (
  "token_hash" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "captcha_redemptions_pkey" PRIMARY KEY ("token_hash")
);
CREATE INDEX "captcha_redemptions_expires_at_idx" ON "captcha_redemptions"("expires_at");
