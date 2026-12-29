-- P-011: tipe pesanan Delivery, ongkir per pesanan (titipan kurir, bukan pendapatan), dan catatan serah ongkir per outlet.
-- AlterTable: kolom berdefault 0, pesanan lama tetap tanpa ongkir.
ALTER TABLE `orders` ADD COLUMN `shipping_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    MODIFY `type` ENUM('DINE_IN', 'TAKEAWAY', 'LANGSUNG', 'ONLINE', 'DELIVERY') NOT NULL;

-- CreateTable
CREATE TABLE `shipping_handovers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `note` VARCHAR(120) NOT NULL DEFAULT '',
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `shipping_handovers_store_id_date_idx`(`store_id`, `date`),
    INDEX `shipping_handovers_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `shipping_handovers` ADD CONSTRAINT `shipping_handovers_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shipping_handovers` ADD CONSTRAINT `shipping_handovers_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `shipping_handovers` ADD CONSTRAINT `shipping_handovers_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
