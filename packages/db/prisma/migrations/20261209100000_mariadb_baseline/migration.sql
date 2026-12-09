-- CreateTable
CREATE TABLE `stores` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `slug` VARCHAR(63) NOT NULL,
    `tagline` VARCHAR(80) NOT NULL DEFAULT '',
    `address` VARCHAR(160) NOT NULL DEFAULT '',
    `city` VARCHAR(80) NOT NULL DEFAULT '',
    `phone` VARCHAR(20) NOT NULL DEFAULT '',
    `email` VARCHAR(120) NOT NULL DEFAULT '',
    `timezone` VARCHAR(8) NOT NULL DEFAULT 'WIB',
    `logo_url` TEXT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `stores_slug_key`(`slug`),
    INDEX `stores_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `store_settings` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `tax_name` VARCHAR(16) NOT NULL DEFAULT 'Pajak',
    `tax_rate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `service_rate` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `rounding` INTEGER NOT NULL DEFAULT 0,
    `reservation_minutes` INTEGER NOT NULL DEFAULT 2,
    `qr_payment_mode` ENUM('BOTH', 'CASHIER', 'NOW') NOT NULL DEFAULT 'BOTH',
    `auto_confirm_qr` BOOLEAN NOT NULL DEFAULT false,
    `max_pending_per_table` INTEGER NOT NULL DEFAULT 3,
    `eta_step_minutes` INTEGER NOT NULL DEFAULT 2,
    `show_eta` BOOLEAN NOT NULL DEFAULT true,
    `sound_on_new_order` BOOLEAN NOT NULL DEFAULT false,
    `web_enabled` BOOLEAN NOT NULL DEFAULT true,
    `qr_enabled` BOOLEAN NOT NULL DEFAULT true,
    `hours_enabled` BOOLEAN NOT NULL DEFAULT false,
    `payment_methods` JSON NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `store_settings_store_id_key`(`store_id`),
    INDEX `store_settings_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `receipt_settings` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `header` VARCHAR(200) NOT NULL DEFAULT '',
    `footer` VARCHAR(200) NOT NULL DEFAULT '',
    `show_logo` BOOLEAN NOT NULL DEFAULT true,
    `show_address` BOOLEAN NOT NULL DEFAULT true,
    `show_phone` BOOLEAN NOT NULL DEFAULT true,
    `paper_width` VARCHAR(2) NOT NULL DEFAULT '80',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `receipt_settings_store_id_key`(`store_id`),
    INDEX `receipt_settings_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `store_hours` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `day_of_week` INTEGER NOT NULL,
    `is_open` BOOLEAN NOT NULL DEFAULT true,
    `open_time` VARCHAR(5) NOT NULL DEFAULT '08:00',
    `close_time` VARCHAR(5) NOT NULL DEFAULT '22:00',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `store_hours_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `store_hours_store_id_day_of_week_key`(`store_id`, `day_of_week`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `holidays` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `note` VARCHAR(120) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `holidays_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `holidays_store_id_date_key`(`store_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `role` ENUM('OWNER', 'MANAGER', 'CASHIER', 'KITCHEN') NOT NULL,
    `pin_hash` VARCHAR(255) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `must_change_pin` BOOLEAN NOT NULL DEFAULT false,
    `pin_updated_at` DATETIME(3) NULL,
    `failed_pin_attempts` INTEGER NOT NULL DEFAULT 0,
    `locked_until` DATETIME(3) NULL,
    `setup_token_hash` VARCHAR(128) NULL,
    `setup_token_expires_at` DATETIME(3) NULL,
    `session_version` INTEGER NOT NULL DEFAULT 1,
    `email` VARCHAR(200) NULL,
    `email_verified_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `staff_store_id_is_active_idx`(`store_id`, `is_active`),
    INDEX `staff_tenant_id_idx`(`tenant_id`),
    INDEX `staff_setup_token_hash_idx`(`setup_token_hash`),
    UNIQUE INDEX `staff_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `categories` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `categories_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `categories_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredients` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `base_unit` VARCHAR(16) NOT NULL,
    `cost_per_base_unit` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `min_cost_per_base_unit` DECIMAL(14, 4) NULL,
    `max_cost_per_base_unit` DECIMAL(14, 4) NULL,
    `min_stock` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `current_stock` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `reserved_stock` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ingredients_store_id_is_active_idx`(`store_id`, `is_active`),
    INDEX `ingredients_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `ingredients_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ingredient_units` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `name` VARCHAR(20) NOT NULL,
    `conversion_factor` DECIMAL(14, 4) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `ingredient_units_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `ingredient_units_ingredient_id_name_key`(`ingredient_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `products` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `category_id` CHAR(36) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(200) NOT NULL DEFAULT '',
    `price` DECIMAL(14, 2) NOT NULL,
    `image_url` VARCHAR(2048) NOT NULL DEFAULT '',
    `is_tracked` BOOLEAN NOT NULL DEFAULT true,
    `cost_price` INTEGER NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `products_store_id_category_id_idx`(`store_id`, `category_id`),
    INDEX `products_store_id_is_active_idx`(`store_id`, `is_active`),
    INDEX `products_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `products_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_channels` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `channel` ENUM('POS', 'QR', 'WEB') NOT NULL,
    `is_published` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `product_channels_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `product_channels_product_id_channel_key`(`product_id`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipe_items` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recipe_items_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `recipe_items_product_id_ingredient_id_key`(`product_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `modifiers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `price` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `modifiers_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `modifiers_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_modifiers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NOT NULL,
    `modifier_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `product_modifiers_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `product_modifiers_product_id_modifier_id_key`(`product_id`, `modifier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `modifier_effects` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `modifier_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `mode` ENUM('ADD', 'REPLACE') NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `replaces_ingredient_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `modifier_effects_modifier_id_idx`(`modifier_id`),
    INDEX `modifier_effects_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tables` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `area` ENUM('INDOOR', 'OUTDOOR') NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `tables_store_id_is_active_idx`(`store_id`, `is_active`),
    INDEX `tables_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `tables_store_id_name_key`(`store_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `table_tokens` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `table_id` CHAR(36) NOT NULL,
    `token` VARCHAR(128) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,

    UNIQUE INDEX `table_tokens_token_key`(`token`),
    INDEX `table_tokens_table_id_revoked_at_idx`(`table_id`, `revoked_at`),
    INDEX `table_tokens_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `table_sessions` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `table_id` CHAR(36) NOT NULL,
    `status` ENUM('OPEN', 'CLOSED') NOT NULL DEFAULT 'OPEN',
    `started_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `ended_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `table_sessions_table_id_status_idx`(`table_id`, `status`),
    INDEX `table_sessions_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `orders` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `order_no` VARCHAR(32) NOT NULL,
    `idempotency_key` VARCHAR(64) NOT NULL,
    `channel` ENUM('POS', 'TABLE_QR', 'WEBSITE') NOT NULL,
    `type` ENUM('DINE_IN', 'TAKEAWAY', 'LANGSUNG') NOT NULL,
    `table_id` CHAR(36) NULL,
    `table_session_id` CHAR(36) NULL,
    `customer_name` VARCHAR(80) NULL,
    `customer_phone` VARCHAR(20) NULL,
    `note` VARCHAR(200) NOT NULL DEFAULT '',
    `subtotal` DECIMAL(14, 2) NOT NULL,
    `discount_percent` DECIMAL(5, 2) NOT NULL DEFAULT 0,
    `discount_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `service_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `tax_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `rounding_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `hpp_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `total` DECIMAL(14, 2) NOT NULL,
    `status` ENUM('PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'PENDING_CONFIRMATION',
    `payment_status` ENUM('UNPAID', 'PENDING', 'PAID', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'UNPAID',
    `payment_method` ENUM('CASH', 'QRIS', 'CARD', 'UNPAID') NULL,
    `cancel_reason` VARCHAR(200) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `confirmed_at` DATETIME(3) NULL,
    `cancelled_at` DATETIME(3) NULL,

    UNIQUE INDEX `orders_idempotency_key_key`(`idempotency_key`),
    INDEX `orders_store_id_status_idx`(`store_id`, `status`),
    INDEX `orders_store_id_created_at_idx`(`store_id`, `created_at`),
    INDEX `orders_store_id_channel_idx`(`store_id`, `channel`),
    INDEX `orders_table_id_idx`(`table_id`),
    INDEX `orders_table_session_id_idx`(`table_session_id`),
    INDEX `orders_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `orders_store_id_order_no_key`(`store_id`, `order_no`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_items` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `product_id` CHAR(36) NULL,
    `name_snapshot` VARCHAR(80) NOT NULL,
    `unit_price` DECIMAL(14, 2) NOT NULL,
    `quantity` INTEGER NOT NULL,
    `note` VARCHAR(120) NOT NULL DEFAULT '',
    `line_total` DECIMAL(14, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_items_order_id_idx`(`order_id`),
    INDEX `order_items_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_item_modifiers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `order_item_id` CHAR(36) NOT NULL,
    `modifier_id` CHAR(36) NULL,
    `name_snapshot` VARCHAR(60) NOT NULL,
    `price` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_item_modifiers_order_item_id_idx`(`order_item_id`),
    INDEX `order_item_modifiers_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_ingredients` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `reserved_quantity` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `consumed_quantity` DECIMAL(14, 4) NOT NULL DEFAULT 0,
    `status` ENUM('RESERVED', 'CONSUMED', 'RELEASED') NOT NULL DEFAULT 'RESERVED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_ingredients_ingredient_id_status_idx`(`ingredient_id`, `status`),
    INDEX `order_ingredients_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `order_ingredients_order_id_ingredient_id_key`(`order_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `payments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `method` ENUM('CASH', 'QRIS', 'CARD', 'UNPAID') NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `status` ENUM('UNPAID', 'PENDING', 'PAID', 'FAILED', 'REFUNDED') NOT NULL DEFAULT 'PAID',
    `reference` VARCHAR(120) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `payments_order_id_idx`(`order_id`),
    INDEX `payments_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_status_history` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NOT NULL,
    `from_status` ENUM('PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') NULL,
    `to_status` ENUM('PENDING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED') NOT NULL,
    `actor_staff_id` CHAR(36) NULL,
    `actor_name` VARCHAR(80) NOT NULL,
    `note` VARCHAR(200) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `order_status_history_order_id_idx`(`order_id`),
    INDEX `order_status_history_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `service_requests` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `table_id` CHAR(36) NOT NULL,
    `table_session_id` CHAR(36) NULL,
    `type` ENUM('WAITER', 'BILL') NOT NULL,
    `status` ENUM('PENDING', 'DONE') NOT NULL DEFAULT 'PENDING',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `handled_at` DATETIME(3) NULL,
    `handled_by_staff_id` CHAR(36) NULL,

    INDEX `service_requests_table_id_status_idx`(`table_id`, `status`),
    INDEX `service_requests_table_session_id_status_idx`(`table_session_id`, `status`),
    INDEX `service_requests_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `order_sequences` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `channel` ENUM('POS', 'TABLE_QR', 'WEBSITE') NOT NULL,
    `last_number` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `order_sequences_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `order_sequences_store_id_channel_key`(`store_id`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `channel_syncs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `channel` ENUM('POS', 'QR', 'WEB') NOT NULL,
    `status` ENUM('OK', 'FAIL') NOT NULL DEFAULT 'OK',
    `last_synced_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `channel_syncs_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `channel_syncs_store_id_channel_key`(`store_id`, `channel`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `audit_logs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `actor_staff_id` CHAR(36) NULL,
    `actor_name` VARCHAR(80) NOT NULL,
    `action` VARCHAR(200) NOT NULL,
    `entity_type` VARCHAR(40) NOT NULL,
    `entity_id` VARCHAR(64) NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `audit_logs_store_id_created_at_idx`(`store_id`, `created_at`),
    INDEX `audit_logs_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_movements` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `store_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `order_id` CHAR(36) NULL,
    `type` ENUM('OPENING', 'OPENING_BALANCE', 'PURCHASE', 'CONSUMPTION', 'WASTE', 'ADJUSTMENT', 'RESERVE', 'RELEASE', 'REVERSAL') NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unit_cost` DECIMAL(14, 4) NULL,
    `purchase_id` CHAR(36) NULL,
    `is_physical` BOOLEAN NOT NULL DEFAULT true,
    `reference` VARCHAR(64) NOT NULL DEFAULT '-',
    `reason` VARCHAR(200) NOT NULL DEFAULT '',
    `actor_staff_id` CHAR(36) NULL,
    `actor_name` VARCHAR(80) NOT NULL DEFAULT 'Sistem',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_movements_ingredient_id_created_at_idx`(`ingredient_id`, `created_at`),
    INDEX `stock_movements_order_id_idx`(`order_id`),
    INDEX `stock_movements_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenants` (
    `id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `slug` VARCHAR(63) NOT NULL,
    `owner_name` VARCHAR(80) NOT NULL DEFAULT '',
    `status` ENUM('TRIAL', 'ACTIVE', 'OVERDUE', 'SUSPENDED', 'TERMINATED') NOT NULL DEFAULT 'TRIAL',
    `trial_ends_at` DATETIME(3) NULL,
    `subscription_ends_at` DATETIME(3) NULL,
    `suspended_at` DATETIME(3) NULL,
    `terminated_at` DATETIME(3) NULL,
    `delete_after` DATETIME(3) NULL,
    `notes` VARCHAR(2000) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `tenants_slug_key`(`slug`),
    INDEX `tenants_status_idx`(`status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plans` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(40) NOT NULL,
    `price` DECIMAL(12, 2) NOT NULL,
    `max_outlets` INTEGER NOT NULL,
    `max_staff` INTEGER NULL,
    `max_products` INTEGER NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `plans_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `features` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `description` VARCHAR(200) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `features_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `plan_features` (
    `id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `feature_id` CHAR(36) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `plan_features_plan_id_feature_id_key`(`plan_id`, `feature_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `subscriptions` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `current_period_start` DATETIME(3) NOT NULL,
    `current_period_end` DATETIME(3) NOT NULL,
    `cancel_at_period_end` BOOLEAN NOT NULL DEFAULT false,
    `trial_plan_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `subscriptions_tenant_id_key`(`tenant_id`),
    INDEX `subscriptions_plan_id_idx`(`plan_id`),
    INDEX `subscriptions_trial_plan_id_idx`(`trial_plan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `admin_users` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(160) NOT NULL,
    `name` VARCHAR(80) NOT NULL,
    `password_hash` VARCHAR(255) NOT NULL,
    `role` ENUM('ADMIN', 'FINANCE', 'SUPPORT') NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `admin_users_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `refresh_tokens` (
    `id` CHAR(36) NOT NULL,
    `type` ENUM('ADMIN', 'STAFF') NOT NULL,
    `user_id` CHAR(36) NOT NULL,
    `token_hash` VARCHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,
    `revoked_at` DATETIME(3) NULL,
    `replaced_by_token_hash` VARCHAR(64) NULL,
    `user_agent` VARCHAR(300) NULL,
    `ip` VARCHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `refresh_tokens_token_hash_key`(`token_hash`),
    INDEX `refresh_tokens_user_id_type_idx`(`user_id`, `type`),
    INDEX `refresh_tokens_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `scheduled_plan_changes` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `from_plan_id` CHAR(36) NOT NULL,
    `to_plan_id` CHAR(36) NOT NULL,
    `effective_at` DATETIME(3) NOT NULL,
    `status` ENUM('PENDING', 'APPLIED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `failure_reason` VARCHAR(1000) NULL,
    `violation_details` JSON NULL,
    `notified_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `scheduled_plan_changes_tenant_id_status_idx`(`tenant_id`, `status`),
    INDEX `scheduled_plan_changes_effective_at_idx`(`effective_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `admin_audit_logs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NULL,
    `actor_admin_id` CHAR(36) NULL,
    `actor_name` VARCHAR(80) NOT NULL,
    `action` VARCHAR(200) NOT NULL,
    `entity_type` VARCHAR(60) NOT NULL,
    `entity_id` VARCHAR(64) NULL,
    `before` JSON NULL,
    `after` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `admin_audit_logs_tenant_id_created_at_idx`(`tenant_id`, `created_at`),
    INDEX `admin_audit_logs_actor_admin_id_created_at_idx`(`actor_admin_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoices` (
    `id` CHAR(36) NOT NULL,
    `invoice_no` VARCHAR(32) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `plan_id` CHAR(36) NOT NULL,
    `plan_name` VARCHAR(40) NOT NULL,
    `period_start` DATETIME(3) NOT NULL,
    `period_end` DATETIME(3) NOT NULL,
    `period_days` INTEGER NOT NULL DEFAULT 30,
    `due_at` DATETIME(3) NOT NULL,
    `base_amount` DECIMAL(14, 2) NOT NULL,
    `unique_code` INTEGER NOT NULL,
    `total_amount` DECIMAL(14, 2) NOT NULL,
    `status` ENUM('UNPAID', 'PENDING_VERIFICATION', 'PAID', 'OVERDUE', 'CANCELLED') NOT NULL DEFAULT 'UNPAID',
    `payment_method` ENUM('MANUAL_TRANSFER', 'MIDTRANS', 'XENDIT') NOT NULL DEFAULT 'MANUAL_TRANSFER',
    `provider_ref` VARCHAR(120) NULL,
    `subscription_extended_at` DATETIME(3) NULL,
    `reviewed_by_admin_id` CHAR(36) NULL,
    `reviewed_at` DATETIME(3) NULL,
    `rejection_reason` VARCHAR(500) NULL,
    `verified_at` DATETIME(3) NULL,
    `reminder_count` INTEGER NOT NULL DEFAULT 0,
    `last_reminder_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `invoices_invoice_no_key`(`invoice_no`),
    INDEX `invoices_tenant_id_status_idx`(`tenant_id`, `status`),
    INDEX `invoices_status_due_at_idx`(`status`, `due_at`),
    UNIQUE INDEX `invoices_tenant_id_period_start_period_end_key`(`tenant_id`, `period_start`, `period_end`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_proofs` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `storage_key` VARCHAR(300) NOT NULL,
    `original_name` VARCHAR(255) NOT NULL,
    `mime_type` VARCHAR(80) NOT NULL,
    `size_bytes` INTEGER NOT NULL,
    `sha256` VARCHAR(64) NOT NULL,
    `uploaded_by_staff_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `invoice_proofs_invoice_id_idx`(`invoice_id`),
    INDEX `invoice_proofs_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `invoice_payments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `invoice_id` CHAR(36) NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `method` ENUM('MANUAL_TRANSFER', 'MIDTRANS', 'XENDIT') NOT NULL,
    `status` ENUM('PAID', 'REFUNDED') NOT NULL DEFAULT 'PAID',
    `verified_by_admin_id` CHAR(36) NULL,
    `reference` VARCHAR(120) NULL,
    `note` VARCHAR(500) NULL,
    `paid_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `invoice_payments_invoice_id_idx`(`invoice_id`),
    INDEX `invoice_payments_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `bank_accounts` (
    `id` CHAR(36) NOT NULL,
    `bank_name` VARCHAR(80) NOT NULL,
    `account_number` VARCHAR(40) NOT NULL,
    `account_holder_name` VARCHAR(80) NOT NULL,
    `is_active` BOOLEAN NOT NULL DEFAULT true,
    `sort_order` INTEGER NOT NULL DEFAULT 0,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `bank_accounts_is_active_sort_order_idx`(`is_active`, `sort_order`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `tenant_notifications` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `type` ENUM('BILLING_REMINDER', 'INVOICE_PAID', 'INVOICE_REJECTED', 'SUBSCRIPTION_OVERDUE', 'SUBSCRIPTION_SUSPENDED', 'SUBSCRIPTION_TERMINATED', 'GENERAL') NOT NULL,
    `title` VARCHAR(160) NOT NULL,
    `message` VARCHAR(1000) NOT NULL,
    `read_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `tenant_notifications_tenant_id_read_at_idx`(`tenant_id`, `read_at`),
    INDEX `tenant_notifications_tenant_id_created_at_idx`(`tenant_id`, `created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `expenses` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `category` ENUM('GAJI', 'SEWA', 'UTILITAS', 'PENYUSUTAN', 'LAINNYA', 'BELANJA_BAHAN') NOT NULL,
    `description` VARCHAR(200) NOT NULL DEFAULT '',
    `amount` INTEGER NOT NULL,
    `payment_method` ENUM('CASH', 'TRANSFER', 'LAINNYA') NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `expenses_tenant_id_date_category_idx`(`tenant_id`, `date`, `category`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `contact` VARCHAR(120) NOT NULL DEFAULT '',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `suppliers_tenant_id_idx`(`tenant_id`),
    UNIQUE INDEX `suppliers_tenant_id_name_key`(`tenant_id`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchases` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `supplier_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `reference` VARCHAR(64) NULL,
    `status` ENUM('UNPAID', 'PARTIAL', 'PAID', 'VOID') NOT NULL DEFAULT 'UNPAID',
    `total_amount` DECIMAL(14, 2) NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `purchases_tenant_id_date_status_idx`(`tenant_id`, `date`, `status`),
    INDEX `purchases_tenant_id_supplier_id_idx`(`tenant_id`, `supplier_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_items` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `purchase_id` CHAR(36) NOT NULL,
    `ingredient_id` CHAR(36) NOT NULL,
    `quantity` DECIMAL(14, 4) NOT NULL,
    `unit` VARCHAR(20) NOT NULL,
    `unit_cost` DECIMAL(14, 2) NOT NULL,
    `line_total` DECIMAL(14, 2) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `purchase_items_purchase_id_idx`(`purchase_id`),
    INDEX `purchase_items_tenant_id_ingredient_id_idx`(`tenant_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_payments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `purchase_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `method` ENUM('CASH', 'TRANSFER', 'LAINNYA') NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `purchase_payments_tenant_id_date_idx`(`tenant_id`, `date`),
    INDEX `purchase_payments_purchase_id_idx`(`purchase_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `owner_equity_entries` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `type` ENUM('SETORAN_TUNAI', 'SETORAN_PERSEDIAAN_AWAL', 'SETORAN_ASET', 'PRIVE') NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `payment_method` ENUM('CASH', 'TRANSFER', 'LAINNYA') NOT NULL,
    `description` VARCHAR(200) NOT NULL DEFAULT '',
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,
    `fixed_asset_id` CHAR(36) NULL,

    UNIQUE INDEX `owner_equity_entries_fixed_asset_id_key`(`fixed_asset_id`),
    INDEX `owner_equity_entries_tenant_id_date_type_idx`(`tenant_id`, `date`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchase_refunds` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `purchase_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `method` ENUM('CASH', 'TRANSFER', 'LAINNYA') NOT NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `purchase_refunds_tenant_id_date_idx`(`tenant_id`, `date`),
    INDEX `purchase_refunds_purchase_id_idx`(`purchase_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `fixed_assets` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `acquisition_date` DATE NOT NULL,
    `cost` DECIMAL(14, 2) NOT NULL,
    `useful_life_months` INTEGER NOT NULL,
    `salvage_value` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `method` ENUM('GARIS_LURUS') NOT NULL DEFAULT 'GARIS_LURUS',
    `funding_source` ENUM('KAS', 'UTANG', 'SETORAN_PEMILIK') NOT NULL,
    `loan_id` CHAR(36) NULL,
    `status` ENUM('ACTIVE', 'VOID') NOT NULL DEFAULT 'ACTIVE',
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `fixed_assets_tenant_id_acquisition_date_status_idx`(`tenant_id`, `acquisition_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loans` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `lender` VARCHAR(120) NOT NULL,
    `principal` DECIMAL(14, 2) NOT NULL,
    `disbursement_date` DATE NOT NULL,
    `annual_rate_percent` DECIMAL(6, 2) NOT NULL DEFAULT 0,
    `tenor_months` INTEGER NOT NULL,
    `installment_method` ENUM('ANUITAS', 'POKOK_TETAP') NOT NULL DEFAULT 'POKOK_TETAP',
    `accrue_interest` BOOLEAN NOT NULL DEFAULT false,
    `status` ENUM('ACTIVE', 'PAID', 'VOID') NOT NULL DEFAULT 'ACTIVE',
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `loans_tenant_id_disbursement_date_status_idx`(`tenant_id`, `disbursement_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_payments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `loan_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `principal_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `interest_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `method` ENUM('CASH', 'TRANSFER', 'LAINNYA') NOT NULL,
    `installment_id` CHAR(36) NULL,
    `variance_amount` DECIMAL(14, 2) NOT NULL DEFAULT 0,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `loan_payments_tenant_id_date_idx`(`tenant_id`, `date`),
    INDEX `loan_payments_loan_id_idx`(`loan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `loan_installments` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `loan_id` CHAR(36) NOT NULL,
    `due_date` DATE NOT NULL,
    `principal_amount` DECIMAL(14, 2) NOT NULL,
    `interest_amount` DECIMAL(14, 2) NOT NULL,
    `status` ENUM('SCHEDULED', 'PAID', 'VOID') NOT NULL DEFAULT 'SCHEDULED',
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `loan_installments_tenant_id_due_date_status_idx`(`tenant_id`, `due_date`, `status`),
    INDEX `loan_installments_loan_id_idx`(`loan_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `cash_counts` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `source` ENUM('LACI_KASIR', 'REKENING_BANK', 'LAINNYA') NOT NULL,
    `counted_amount` DECIMAL(14, 2) NOT NULL,
    `system_amount` DECIMAL(14, 2) NOT NULL,
    `difference` DECIMAL(14, 2) NOT NULL,
    `note` VARCHAR(300) NOT NULL DEFAULT '',
    `adjustment_expense_id` CHAR(36) NULL,
    `adjustment_other_income_id` CHAR(36) NULL,
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `cash_counts_tenant_id_date_idx`(`tenant_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `other_incomes` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `date` DATE NOT NULL,
    `amount` DECIMAL(14, 2) NOT NULL,
    `description` VARCHAR(300) NOT NULL DEFAULT '',
    `created_by_id` CHAR(36) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `voided_at` DATETIME(3) NULL,
    `voided_by_id` CHAR(36) NULL,
    `void_reason` VARCHAR(500) NULL,

    INDEX `other_incomes_tenant_id_date_idx`(`tenant_id`, `date`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `period_closes` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `year_month` VARCHAR(7) NOT NULL,
    `closed_by_id` CHAR(36) NULL,
    `closed_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `note` VARCHAR(500) NOT NULL DEFAULT '',
    `reopened_at` DATETIME(3) NULL,
    `reopened_by_id` CHAR(36) NULL,
    `reopen_reason` VARCHAR(500) NULL,

    INDEX `period_closes_tenant_id_year_month_idx`(`tenant_id`, `year_month`),
    UNIQUE INDEX `period_closes_tenant_id_year_month_key`(`tenant_id`, `year_month`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `newsletter_subscribers` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(200) NOT NULL,
    `consent_at` DATETIME(3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `source` VARCHAR(60) NOT NULL DEFAULT 'landing_footer',

    UNIQUE INDEX `newsletter_subscribers_email_key`(`email`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `auth_events` (
    `id` CHAR(36) NOT NULL,
    `event_type` VARCHAR(80) NOT NULL,
    `outcome` VARCHAR(20) NOT NULL,
    `tenant_slug` VARCHAR(63) NULL,
    `identity_id` CHAR(36) NULL,
    `staff_id` CHAR(36) NULL,
    `metadata` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `auth_events_created_at_idx`(`created_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `registration_drafts` (
    `id` CHAR(36) NOT NULL,
    `token_hash` VARCHAR(64) NOT NULL,
    `email` VARCHAR(200) NOT NULL,
    `data` JSON NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expires_at` DATETIME(3) NOT NULL,
    `consumed_at` DATETIME(3) NULL,
    `tenant_id` CHAR(36) NULL,

    UNIQUE INDEX `registration_drafts_token_hash_key`(`token_hash`),
    INDEX `registration_drafts_expires_at_idx`(`expires_at`),
    INDEX `registration_drafts_consumed_at_idx`(`consumed_at`),
    INDEX `registration_drafts_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `consent_records` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `identity_id` CHAR(36) NOT NULL,
    `consent_version` VARCHAR(40) NOT NULL,
    `accepted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `consent_records_tenant_id_idx`(`tenant_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `account_identities` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(200) NOT NULL,
    `email_verified` BOOLEAN NOT NULL,
    `name` VARCHAR(200) NOT NULL,
    `username` VARCHAR(40) NULL,
    `password_hash` VARCHAR(255) NULL,
    `password_updated_at` DATETIME(3) NULL,
    `failed_password_attempts` INTEGER NOT NULL DEFAULT 0,
    `password_locked_until` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `last_login_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `account_identities_email_key`(`email`),
    UNIQUE INDEX `account_identities_username_key`(`username`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `staff_identities` (
    `id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `staff_id` CHAR(36) NOT NULL,
    `identity_id` CHAR(36) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `staff_identities_staff_id_key`(`staff_id`),
    INDEX `staff_identities_tenant_id_idx`(`tenant_id`),
    INDEX `staff_identities_staff_id_idx`(`staff_id`),
    UNIQUE INDEX `staff_identities_identity_id_staff_id_key`(`identity_id`, `staff_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `handoff_codes` (
    `id` CHAR(36) NOT NULL,
    `code_hash` VARCHAR(64) NOT NULL,
    `identity_id` CHAR(36) NOT NULL,
    `staff_id` CHAR(36) NOT NULL,
    `tenant_id` CHAR(36) NOT NULL,
    `tenant_slug` VARCHAR(63) NOT NULL,
    `purpose` VARCHAR(20) NOT NULL DEFAULT 'TENANT_LOGIN',
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `handoff_codes_code_hash_key`(`code_hash`),
    INDEX `handoff_codes_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `verification_codes` (
    `id` CHAR(36) NOT NULL,
    `email` VARCHAR(200) NOT NULL,
    `purpose` VARCHAR(20) NOT NULL,
    `code_hmac` VARCHAR(64) NOT NULL,
    `challenge_hash` VARCHAR(64) NOT NULL,
    `ip` VARCHAR(64) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `expires_at` DATETIME(3) NOT NULL,
    `used_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `verification_codes_challenge_hash_key`(`challenge_hash`),
    INDEX `verification_codes_email_created_at_idx`(`email`, `created_at`),
    INDEX `verification_codes_ip_created_at_idx`(`ip`, `created_at`),
    INDEX `verification_codes_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `captcha_redemptions` (
    `token_hash` VARCHAR(64) NOT NULL,
    `expires_at` DATETIME(3) NOT NULL,

    INDEX `captcha_redemptions_expires_at_idx`(`expires_at`),
    PRIMARY KEY (`token_hash`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `stores` ADD CONSTRAINT `stores_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `store_settings` ADD CONSTRAINT `store_settings_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `receipt_settings` ADD CONSTRAINT `receipt_settings_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `store_hours` ADD CONSTRAINT `store_hours_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `holidays` ADD CONSTRAINT `holidays_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff` ADD CONSTRAINT `staff_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `staff` ADD CONSTRAINT `staff_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `categories` ADD CONSTRAINT `categories_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ingredients` ADD CONSTRAINT `ingredients_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ingredient_units` ADD CONSTRAINT `ingredient_units_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_channels` ADD CONSTRAINT `product_channels_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `modifiers` ADD CONSTRAINT `modifiers_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_modifiers` ADD CONSTRAINT `product_modifiers_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_modifiers` ADD CONSTRAINT `product_modifiers_modifier_id_fkey` FOREIGN KEY (`modifier_id`) REFERENCES `modifiers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `modifier_effects` ADD CONSTRAINT `modifier_effects_modifier_id_fkey` FOREIGN KEY (`modifier_id`) REFERENCES `modifiers`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `modifier_effects` ADD CONSTRAINT `modifier_effects_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `modifier_effects` ADD CONSTRAINT `modifier_effects_replaces_ingredient_id_fkey` FOREIGN KEY (`replaces_ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tables` ADD CONSTRAINT `tables_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `table_tokens` ADD CONSTRAINT `table_tokens_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `table_sessions` ADD CONSTRAINT `table_sessions_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `orders` ADD CONSTRAINT `orders_table_session_id_fkey` FOREIGN KEY (`table_session_id`) REFERENCES `table_sessions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_items` ADD CONSTRAINT `order_items_product_id_fkey` FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_item_modifiers` ADD CONSTRAINT `order_item_modifiers_order_item_id_fkey` FOREIGN KEY (`order_item_id`) REFERENCES `order_items`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_item_modifiers` ADD CONSTRAINT `order_item_modifiers_modifier_id_fkey` FOREIGN KEY (`modifier_id`) REFERENCES `modifiers`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_ingredients` ADD CONSTRAINT `order_ingredients_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_ingredients` ADD CONSTRAINT `order_ingredients_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_status_history` ADD CONSTRAINT `order_status_history_actor_staff_id_fkey` FOREIGN KEY (`actor_staff_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `service_requests` ADD CONSTRAINT `service_requests_table_id_fkey` FOREIGN KEY (`table_id`) REFERENCES `tables`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `service_requests` ADD CONSTRAINT `service_requests_table_session_id_fkey` FOREIGN KEY (`table_session_id`) REFERENCES `table_sessions`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `service_requests` ADD CONSTRAINT `service_requests_handled_by_staff_id_fkey` FOREIGN KEY (`handled_by_staff_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `order_sequences` ADD CONSTRAINT `order_sequences_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `channel_syncs` ADD CONSTRAINT `channel_syncs_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `audit_logs` ADD CONSTRAINT `audit_logs_actor_staff_id_fkey` FOREIGN KEY (`actor_staff_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_store_id_fkey` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_actor_staff_id_fkey` FOREIGN KEY (`actor_staff_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plan_features` ADD CONSTRAINT `plan_features_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `plan_features` ADD CONSTRAINT `plan_features_feature_id_fkey` FOREIGN KEY (`feature_id`) REFERENCES `features`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `subscriptions` ADD CONSTRAINT `subscriptions_trial_plan_id_fkey` FOREIGN KEY (`trial_plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_plan_changes` ADD CONSTRAINT `scheduled_plan_changes_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_plan_changes` ADD CONSTRAINT `scheduled_plan_changes_from_plan_id_fkey` FOREIGN KEY (`from_plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `scheduled_plan_changes` ADD CONSTRAINT `scheduled_plan_changes_to_plan_id_fkey` FOREIGN KEY (`to_plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `admin_audit_logs` ADD CONSTRAINT `admin_audit_logs_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `admin_audit_logs` ADD CONSTRAINT `admin_audit_logs_actor_admin_id_fkey` FOREIGN KEY (`actor_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_plan_id_fkey` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_reviewed_by_admin_id_fkey` FOREIGN KEY (`reviewed_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_proofs` ADD CONSTRAINT `invoice_proofs_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_payments` ADD CONSTRAINT `invoice_payments_invoice_id_fkey` FOREIGN KEY (`invoice_id`) REFERENCES `invoices`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `invoice_payments` ADD CONSTRAINT `invoice_payments_verified_by_admin_id_fkey` FOREIGN KEY (`verified_by_admin_id`) REFERENCES `admin_users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `tenant_notifications` ADD CONSTRAINT `tenant_notifications_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `expenses` ADD CONSTRAINT `expenses_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `suppliers` ADD CONSTRAINT `suppliers_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_items` ADD CONSTRAINT `purchase_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_payments` ADD CONSTRAINT `purchase_payments_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_payments` ADD CONSTRAINT `purchase_payments_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_equity_entries` ADD CONSTRAINT `owner_equity_entries_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_equity_entries` ADD CONSTRAINT `owner_equity_entries_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_equity_entries` ADD CONSTRAINT `owner_equity_entries_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `owner_equity_entries` ADD CONSTRAINT `owner_equity_entries_fixed_asset_id_fkey` FOREIGN KEY (`fixed_asset_id`) REFERENCES `fixed_assets`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_refunds` ADD CONSTRAINT `purchase_refunds_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_refunds` ADD CONSTRAINT `purchase_refunds_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchase_refunds` ADD CONSTRAINT `purchase_refunds_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fixed_assets` ADD CONSTRAINT `fixed_assets_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fixed_assets` ADD CONSTRAINT `fixed_assets_loan_id_fkey` FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fixed_assets` ADD CONSTRAINT `fixed_assets_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `fixed_assets` ADD CONSTRAINT `fixed_assets_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loans` ADD CONSTRAINT `loans_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loans` ADD CONSTRAINT `loans_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loans` ADD CONSTRAINT `loans_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_payments` ADD CONSTRAINT `loan_payments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_payments` ADD CONSTRAINT `loan_payments_loan_id_fkey` FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_payments` ADD CONSTRAINT `loan_payments_installment_id_fkey` FOREIGN KEY (`installment_id`) REFERENCES `loan_installments`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_payments` ADD CONSTRAINT `loan_payments_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `loan_installments` ADD CONSTRAINT `loan_installments_loan_id_fkey` FOREIGN KEY (`loan_id`) REFERENCES `loans`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_counts` ADD CONSTRAINT `cash_counts_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_counts` ADD CONSTRAINT `cash_counts_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `cash_counts` ADD CONSTRAINT `cash_counts_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `other_incomes` ADD CONSTRAINT `other_incomes_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `other_incomes` ADD CONSTRAINT `other_incomes_created_by_id_fkey` FOREIGN KEY (`created_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `other_incomes` ADD CONSTRAINT `other_incomes_voided_by_id_fkey` FOREIGN KEY (`voided_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `period_closes` ADD CONSTRAINT `period_closes_tenant_id_fkey` FOREIGN KEY (`tenant_id`) REFERENCES `tenants`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `period_closes` ADD CONSTRAINT `period_closes_closed_by_id_fkey` FOREIGN KEY (`closed_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `period_closes` ADD CONSTRAINT `period_closes_reopened_by_id_fkey` FOREIGN KEY (`reopened_by_id`) REFERENCES `staff`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Ditambahkan manual (tidak dibuat Prisma). Setara dengan keadaan akhir
-- migrasi PostgreSQL di prisma/migrations-postgres.
-- ---------------------------------------------------------------------------

-- Email staf unik per tenant bila terisi (PostgreSQL: indeks parsial WHERE email IS NOT NULL AND email <> '').
ALTER TABLE `staff` ADD COLUMN `email_key` VARCHAR(200) AS (NULLIF(`email`, '')) PERSISTENT;
CREATE UNIQUE INDEX `staff_tenant_id_email_key` ON `staff`(`tenant_id`, `email_key`);

-- CHECK: perbandingan biner karena collation utf8mb4_unicode_ci tidak membedakan huruf besar/kecil.
ALTER TABLE `staff` ADD CONSTRAINT `staff_email_lowercase_check` CHECK (`email` IS NULL OR CAST(`email` AS BINARY) = CAST(LOWER(`email`) AS BINARY));
ALTER TABLE `products` ADD CONSTRAINT `products_cost_price_nonnegative` CHECK (`cost_price` IS NULL OR `cost_price` >= 0);
ALTER TABLE `account_identities` ADD CONSTRAINT `account_identities_username_format_check` CHECK (`username` IS NULL OR `username` REGEXP '(?-i)^[a-z0-9][a-z0-9._-]{2,39}$');
ALTER TABLE `account_identities` ADD CONSTRAINT `account_identities_email_lowercase_check` CHECK (CAST(`email` AS BINARY) = CAST(LOWER(`email`) AS BINARY));
ALTER TABLE `verification_codes` ADD CONSTRAINT `verification_codes_purpose_check` CHECK (CAST(`purpose` AS BINARY) IN ('REGISTER', 'LOGIN', 'RESET', 'VERIFY_EMAIL'));
ALTER TABLE `verification_codes` ADD CONSTRAINT `verification_codes_email_lowercase_check` CHECK (CAST(`email` AS BINARY) = CAST(LOWER(`email`) AS BINARY));

-- Data bawaan dari migrasi lama: fitur, paket BASIC dan USAHA (Expert), dan tenant awal kopisore.
INSERT INTO tenants (id, name, slug, owner_name, status, trial_ends_at, subscription_ends_at, suspended_at, terminated_at, delete_after, notes, created_at, updated_at) VALUES ('00000000-0000-0000-0000-000000000001', 'Kopi Sore', 'kopisore', 'Pemilik', 'ACTIVE', NULL, CURRENT_TIMESTAMP(3) + INTERVAL 30 DAY, NULL, NULL, NULL, '', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('4dce88f8-5b9f-428e-8c45-dae78122eab2', 'inv', 'Inventori & stok', 'Bahan baku, stok masuk, opname, dan riwayat stok.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('e2778417-9172-4dea-a945-9ef68ed62d42', 'mod', 'Modifier menu', 'Pilihan tambahan dan pengganti pada menu.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('6416c154-ee71-472a-860b-ce6c6d3c64f2', 'bal', 'Neraca', 'Laporan posisi keuangan dan saldo kas.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('c6e9b542-29c3-4522-9511-2877692de4e8', 'cash', 'Hitung kas', 'Hitung kas fisik dan penyesuaian selisih.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('20fcd08f-650f-4322-97e1-a3ad997e5856', 'close', 'Tutup periode', 'Mengunci transaksi bulan yang sudah ditutup.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('a515a004-ed9c-4bbf-8694-f1465c46abb2', 'buy', 'Pembelian & supplier', 'Pembelian, utang, dan pembayaran supplier.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('a9347ae3-8761-4016-83de-fdfdad84edb2', 'asset', 'Aset tetap', 'Aset tetap dan penyusutan.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('7a2ac4b5-fbcf-429d-acfc-b22bd083c199', 'loan', 'Pinjaman', 'Pinjaman, angsuran, dan bunga.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('052405b3-3333-4155-b8d4-ae0cc49bcbe8', 'equity', 'Modal pemilik', 'Setoran modal dan prive.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('b45313e2-f67c-4076-8b4c-f552cab882a4', 'audit', 'Jejak audit', 'Riwayat perubahan data oleh staf.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('3236fb92-e5e3-4883-9895-6a937c072a34', 'multi', 'Multi-usaha', 'Omset semua usaha dan tambah usaha.', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO features (id, code, name, description, created_at, updated_at) VALUES ('550b69ae-a9e3-4b4c-ab49-28116dfeabcc', 'backup', 'Ekspor lengkap', 'Ekspor seluruh data usaha (JSON).', CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plans (id, code, name, price, max_outlets, max_staff, max_products, is_active, sort_order, created_at, updated_at) VALUES ('9e367f88-fb67-4285-837b-bbf7f2810301', 'USAHA', 'Per Usaha', 50000.00, 100, NULL, NULL, true, 0, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plans (id, code, name, price, max_outlets, max_staff, max_products, is_active, sort_order, created_at, updated_at) VALUES ('b5dba514-b164-4668-a009-1dc594829341', 'BASIC', 'Basic', 50000.00, 1, NULL, NULL, true, 0, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('adaf7e24-f28a-4027-8d9d-68b82b490524', '9e367f88-fb67-4285-837b-bbf7f2810301', '4dce88f8-5b9f-428e-8c45-dae78122eab2', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('1908dd65-299c-4576-b23b-9df84bae6416', '9e367f88-fb67-4285-837b-bbf7f2810301', 'e2778417-9172-4dea-a945-9ef68ed62d42', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('30a272df-e775-4221-b5ff-9908d9b29ed4', '9e367f88-fb67-4285-837b-bbf7f2810301', '6416c154-ee71-472a-860b-ce6c6d3c64f2', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('df41998c-8ff0-418e-b1ce-761310694293', '9e367f88-fb67-4285-837b-bbf7f2810301', 'c6e9b542-29c3-4522-9511-2877692de4e8', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('54f9d4c3-d7f7-4a80-9f53-0d2c8541762e', '9e367f88-fb67-4285-837b-bbf7f2810301', '20fcd08f-650f-4322-97e1-a3ad997e5856', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('67cb9a92-2711-4727-92da-bc375fea2829', '9e367f88-fb67-4285-837b-bbf7f2810301', 'a515a004-ed9c-4bbf-8694-f1465c46abb2', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('aa3da702-144d-4dc8-9433-ecd745550563', '9e367f88-fb67-4285-837b-bbf7f2810301', 'a9347ae3-8761-4016-83de-fdfdad84edb2', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('80af4516-7fa5-4696-a3b4-6d1178613e38', '9e367f88-fb67-4285-837b-bbf7f2810301', '7a2ac4b5-fbcf-429d-acfc-b22bd083c199', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('1265dc4a-57b2-4cbf-9d24-7653e8f0bbbc', '9e367f88-fb67-4285-837b-bbf7f2810301', '052405b3-3333-4155-b8d4-ae0cc49bcbe8', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('bd49d928-3d51-44cf-8778-2b3c782a51af', '9e367f88-fb67-4285-837b-bbf7f2810301', 'b45313e2-f67c-4076-8b4c-f552cab882a4', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('982640b7-218c-4374-82fa-f6a30105b1cb', '9e367f88-fb67-4285-837b-bbf7f2810301', '3236fb92-e5e3-4883-9895-6a937c072a34', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
INSERT INTO plan_features (id, plan_id, feature_id, enabled, created_at, updated_at) VALUES ('ec91e656-99c4-4ab6-b6a7-248b58c2084b', '9e367f88-fb67-4285-837b-bbf7f2810301', '550b69ae-a9e3-4b4c-ab49-28116dfeabcc', true, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3));
