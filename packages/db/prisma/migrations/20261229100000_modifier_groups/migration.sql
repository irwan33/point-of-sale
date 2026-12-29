-- P-010: grup pilihan modifier (minimal/maksimal per porsi), urutan pilihan, salinan nama grup di baris pesanan.
-- CreateTable
CREATE TABLE `modifier_groups` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `min_select` INTEGER NOT NULL DEFAULT 0,
    `max_select` INTEGER NOT NULL DEFAULT 1,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `modifier_groups_store_id_name_key`(`store_id`, `name`),
    INDEX `modifier_groups_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable: kolom baru nullable/berdefault, data lama tidak berubah (modifier lama = tanpa grup).
ALTER TABLE `modifiers` ADD COLUMN `group_id` CHAR(36) NULL,
    ADD COLUMN `sort_order` INTEGER NOT NULL DEFAULT 0;

ALTER TABLE `order_item_modifiers` ADD COLUMN `group_name_snapshot` VARCHAR(60) NULL,
    ADD COLUMN `sort_order` INTEGER NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX `modifiers_group_id_idx` ON `modifiers`(`group_id`);

-- AddForeignKey
ALTER TABLE `modifier_groups` ADD CONSTRAINT `modifier_groups_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `modifiers` ADD CONSTRAINT `modifiers_group_id_fkey` FOREIGN KEY (`group_id`) REFERENCES `modifier_groups`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
