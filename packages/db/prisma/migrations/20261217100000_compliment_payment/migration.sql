-- AlterTable
ALTER TABLE `orders` MODIFY `payment_method` ENUM('CASH', 'QRIS', 'CARD', 'UNPAID', 'COMPLIMENT') NULL;

-- AlterTable
ALTER TABLE `payments` MODIFY `method` ENUM('CASH', 'QRIS', 'CARD', 'UNPAID', 'COMPLIMENT') NOT NULL;
