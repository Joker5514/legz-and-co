-- Legz and Co: Square payment tracking + webhook idempotency.
-- NOTE: migration history in this repo is messy (duplicate 0000 files).
-- Apply this manually against your MySQL database before enabling
-- PAYMENT_MODE=square. Demo mode works without it only if these columns
-- exist in the deployed schema — apply before deploying this branch.

ALTER TABLE `orders`
  ADD COLUMN `paymentProvider` varchar(50) NULL,
  ADD COLUMN `paymentStatus` varchar(50) DEFAULT 'unpaid',
  ADD COLUMN `squarePaymentId` varchar(255) NULL,
  ADD COLUMN `squarePaymentLinkId` varchar(255) NULL,
  ADD COLUMN `squareOrderId` varchar(255) NULL,
  ADD COLUMN `squareCheckoutUrl` text NULL;

CREATE TABLE IF NOT EXISTS `processedWebhookEvents` (
  `id` int AUTO_INCREMENT PRIMARY KEY,
  `provider` varchar(50) NOT NULL,
  `eventId` varchar(255) NOT NULL UNIQUE,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP
);
