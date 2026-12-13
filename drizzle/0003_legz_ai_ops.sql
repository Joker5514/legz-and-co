-- Legz and Co phase 2: AI customer service / inbox / calls / social queue.
-- Apply manually (migration history has duplicate 0000 files). Without a DB
-- (or before applying), the app runs in clearly-labeled in-memory demo mode:
-- conversations/inbox/calls/posts reset on restart. Nothing is faked as sent.
CREATE TABLE IF NOT EXISTS `csConversations` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `sessionId` varchar(128) NOT NULL UNIQUE,
  `channel` varchar(50) NOT NULL DEFAULT 'website', `customerId` int NULL,
  `contact` varchar(255) NULL,
  `status` enum('open','escalated','resolved','closed') DEFAULT 'open',
  `intent` varchar(50) NULL, `escalated` boolean DEFAULT false, `ticketId` int NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `inboxMessages` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `channel` varchar(50) NOT NULL,
  `externalId` varchar(255) NULL UNIQUE, `conversationId` int NULL,
  `senderId` varchar(255) NULL, `senderName` varchar(255) NULL,
  `body` longtext NOT NULL,
  `direction` enum('inbound','outbound','draft') DEFAULT 'inbound',
  `status` varchar(50) NOT NULL DEFAULT 'new', `intent` varchar(50) NULL,
  `aiReply` longtext NULL, `ticketId` int NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `callLogs` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `callSid` varchar(128) NULL UNIQUE,
  `fromNumber` varchar(50) NULL, `toNumber` varchar(50) NULL,
  `transcript` longtext NULL, `summary` text NULL, `intent` varchar(50) NULL,
  `outcome` varchar(100) NULL, `escalated` boolean DEFAULT false, `durationSec` int NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `ownerNotifications` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `type` varchar(50) NOT NULL,
  `title` varchar(255) NOT NULL, `body` text NULL, `relatedType` varchar(50) NULL,
  `relatedId` int NULL, `isRead` boolean DEFAULT false,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS `kbEntries` (
  `id` int AUTO_INCREMENT PRIMARY KEY, `slug` varchar(100) NOT NULL UNIQUE,
  `category` varchar(100) NOT NULL DEFAULT 'general', `title` varchar(255) NOT NULL,
  `body` longtext NOT NULL, `enabled` boolean DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP);
ALTER TABLE `socialPosts`
  ADD COLUMN `scheduledFor` timestamp NULL,
  ADD COLUMN `linkUrl` varchar(500) NULL,
  ADD COLUMN `hashtags` varchar(500) NULL,
  ADD COLUMN `errorMessage` text NULL,
  ADD COLUMN `mode` varchar(20) DEFAULT 'draft';
