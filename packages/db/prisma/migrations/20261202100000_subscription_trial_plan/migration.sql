-- Paket yang batasnya berlaku selama status TRIAL (pendaftaran mandiri: Growth); null = batas paket langganan.
ALTER TABLE "subscriptions" ADD COLUMN "trial_plan_id" UUID;
CREATE INDEX "subscriptions_trial_plan_id_idx" ON "subscriptions"("trial_plan_id");
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_trial_plan_id_fkey" FOREIGN KEY ("trial_plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
