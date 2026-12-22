-- Service fee online food yang diisi kasir (AMOUNT = Rp, PERCENT = %); nominalnya disimpan di service_amount.
ALTER TABLE `orders` ADD COLUMN `service_fee_type` VARCHAR(8) NULL,
    ADD COLUMN `service_fee_value` DECIMAL(14, 2) NULL;
