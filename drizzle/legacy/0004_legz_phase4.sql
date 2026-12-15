-- Legz and Co phase 4: handoff receipts, opt-out, outreach drafts,
-- production queue, verified reviews. Apply manually after 0002+0003.
-- Without it (or without a DB) the app uses clearly-labeled in-memory
-- demo storage for these; nothing is faked as sent/published.
CREATE TABLE IF NOT EXISTS `outboundReceipts` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `kind` varchar(50) NOT NULL,
  `channel` varchar(50) NOT NULL, `target` varchar(255) NULL,
  `status` varchar(50) NOT NULL, `providerId` varchar(255) NULL,
  `actor` varchar(20) NOT NULL DEFAULT 'system',
  `relatedType` varchar(50) NULL, `relatedId` int NULL, `detail` text NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `contactOptOuts` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `channel` varchar(50) NOT NULL,
  `contact` varchar(255) NOT NULL, `optedOut` boolean DEFAULT true,
  `source` varchar(100) NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `contactOptOuts_channel_contact` (`channel`,`contact`));
CREATE TABLE IF NOT EXISTS `outreachDrafts` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `kind` varchar(50) NOT NULL,
  `channel` varchar(50) NOT NULL DEFAULT 'email', `contact` varchar(255) NULL,
  `subject` varchar(255) NULL, `body` longtext NOT NULL,
  `status` varchar(50) NOT NULL DEFAULT 'pending_approval',
  `relatedType` varchar(50) NULL, `relatedId` int NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `productionJobs` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `orderId` int NOT NULL UNIQUE,
  `stage` varchar(50) NOT NULL DEFAULT 'received', `checklist` json NULL,
  `notes` text NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `productReviews` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `orderId` int NOT NULL,
  `orderItemId` int NOT NULL UNIQUE, `productId` int NOT NULL,
  `customerId` int NULL, `rating` int NOT NULL,
  `title` varchar(255) NULL, `body` longtext NOT NULL,
  `displayName` varchar(100) NULL,
  `status` varchar(50) NOT NULL DEFAULT 'pending',
  `featured` boolean DEFAULT false, `flags` varchar(255) NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
