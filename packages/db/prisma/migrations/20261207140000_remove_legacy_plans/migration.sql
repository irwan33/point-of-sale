-- Paket Starter, Growth, dan Pro dihapus (keputusan pemilik 2026-12-07): semua tenant pindah ke Expert (kode USAHA).
-- Invoice lama tetap menyimpan snapshot plan_name dan nominalnya; hanya rujukan plan_id yang diarahkan ke Expert.
DO $$
DECLARE
  expert_id UUID;
BEGIN
  SELECT id INTO expert_id FROM plans WHERE code = 'USAHA';
  IF expert_id IS NULL THEN
    -- Database baru (seed belum jalan): tidak ada paket untuk dipindahkan.
    DELETE FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO');
    RETURN;
  END IF;
  UPDATE subscriptions SET plan_id = expert_id WHERE plan_id IN (SELECT id FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO'));
  UPDATE subscriptions SET trial_plan_id = expert_id WHERE trial_plan_id IN (SELECT id FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO'));
  UPDATE invoices SET plan_id = expert_id WHERE plan_id IN (SELECT id FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO'));
  DELETE FROM scheduled_plan_changes
  WHERE from_plan_id IN (SELECT id FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO'))
     OR to_plan_id IN (SELECT id FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO'));
  DELETE FROM plans WHERE code IN ('STARTER', 'GROWTH', 'PRO');
END $$;
