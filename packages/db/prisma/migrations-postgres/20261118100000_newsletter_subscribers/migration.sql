CREATE TABLE "newsletter_subscribers" (
  "id" UUID NOT NULL,
  "email" VARCHAR(200) NOT NULL,
  "consent_at" TIMESTAMPTZ(3) NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" VARCHAR(60) NOT NULL DEFAULT 'landing_footer',
  CONSTRAINT "newsletter_subscribers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "newsletter_subscribers_email_key" ON "newsletter_subscribers"("email");
