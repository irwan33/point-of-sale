-- Koreksi data uji pembelian Biji Kopi yang tidak realistis.
-- Sebelum: 20 g @ Rp10.000/g. Sesudah: 2 kg @ Rp100.000/kg (total tetap Rp200.000).
UPDATE "purchase_items" pi
SET "unit" = 'kg',
    "quantity" = 2,
    "unit_cost" = 100000,
    "line_total" = 200000,
    "updated_at" = now()
FROM "purchases" p
WHERE pi."purchase_id" = p."id"
  AND p."reference" = 'NOTA-BIJI-001'
  AND pi."ingredient_id" = (
    SELECT i."id" FROM "ingredients" i
    WHERE i."tenant_id" = p."tenant_id" AND i."name" = 'Biji kopi'
    LIMIT 1
  );

UPDATE "stock_movements" sm
SET "quantity" = 2000,
    "unit_cost" = 100
FROM "purchases" p
WHERE sm."purchase_id" = p."id"
  AND p."reference" = 'NOTA-BIJI-001'
  AND sm."type" = 'PURCHASE';

UPDATE "ingredients" i
SET "current_stock" = i."current_stock" + 1980,
    "updated_at" = now()
FROM "purchases" p
WHERE p."reference" = 'NOTA-BIJI-001'
  AND i."tenant_id" = p."tenant_id"
  AND i."name" = 'Biji kopi';
