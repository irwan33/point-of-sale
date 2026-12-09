-- Login Google dihapus (docs/login-email.md). Tidak ada data produksi; akun yang ada tetap (tabel identitas diganti nama).
DROP TABLE IF EXISTS "oauth_transactions";
DROP TABLE IF EXISTS "staff_invitations";

ALTER TABLE "registration_drafts" DROP COLUMN IF EXISTS "google_sub";
ALTER TABLE "registration_drafts" DROP COLUMN IF EXISTS "state_hash";

-- Identitas Google tanpa password tetap ada; pemiliknya memakai "Lupa password" (kode ke email) untuk masuk lagi.
ALTER TABLE "google_identities" DROP COLUMN "google_sub";
ALTER TABLE "google_identities" RENAME TO "account_identities";
ALTER TABLE "account_identities" RENAME CONSTRAINT "google_identities_pkey" TO "account_identities_pkey";
ALTER TABLE "account_identities" RENAME CONSTRAINT "google_identities_username_format_check" TO "account_identities_username_format_check";
ALTER INDEX "google_identities_username_key" RENAME TO "account_identities_username_key";
ALTER INDEX "google_identities_password_email_key" RENAME TO "account_identities_password_email_key";

ALTER TABLE "staff_google_identities" RENAME TO "staff_identities";
ALTER TABLE "staff_identities" RENAME CONSTRAINT "staff_google_identities_pkey" TO "staff_identities_pkey";
ALTER TABLE "staff_identities" RENAME CONSTRAINT "staff_google_identities_staff_id_fkey" TO "staff_identities_staff_id_fkey";
ALTER TABLE "staff_identities" RENAME CONSTRAINT "staff_google_identities_identity_id_fkey" TO "staff_identities_identity_id_fkey";
ALTER INDEX "staff_google_identities_identity_id_staff_id_key" RENAME TO "staff_identities_identity_id_staff_id_key";
ALTER INDEX "staff_google_identities_tenant_id_idx" RENAME TO "staff_identities_tenant_id_idx";
ALTER INDEX "staff_google_identities_staff_id_idx" RENAME TO "staff_identities_staff_id_idx";
ALTER INDEX "staff_google_identities_staff_id_key" RENAME TO "staff_identities_staff_id_key";
