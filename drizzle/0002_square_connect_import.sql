CREATE TABLE `squareConnections` (
	`id` int AUTO_INCREMENT NOT NULL,
	`merchantId` varchar(255) NOT NULL,
	`locationId` varchar(255),
	`locationName` varchar(255),
	`encryptedAccessToken` longtext,
	`encryptedRefreshToken` longtext,
	`tokenExpiresAt` timestamp,
	`scopes` text,
	`status` varchar(30) NOT NULL DEFAULT 'connected',
	`connectedByUserId` int,
	`connectedAt` timestamp NOT NULL DEFAULT (now()),
	`disconnectedAt` timestamp,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `squareConnections_id` PRIMARY KEY(`id`),
	CONSTRAINT `squareConnections_merchantId_unique` UNIQUE(`merchantId`)
);
--> statement-breakpoint
CREATE TABLE `squareImportRuns` (
	`id` int AUTO_INCREMENT NOT NULL,
	`connectionId` int,
	`actorUserId` int NOT NULL,
	`status` varchar(30) NOT NULL DEFAULT 'completed',
	`createdCount` int NOT NULL DEFAULT 0,
	`updatedCount` int NOT NULL DEFAULT 0,
	`unchangedCount` int NOT NULL DEFAULT 0,
	`skippedCount` int NOT NULL DEFAULT 0,
	`conflictCount` int NOT NULL DEFAULT 0,
	`details` json,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `squareImportRuns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `squareOAuthStates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`stateHash` varchar(64) NOT NULL,
	`userId` int NOT NULL,
	`expiresAt` timestamp NOT NULL,
	`usedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `squareOAuthStates_id` PRIMARY KEY(`id`),
	CONSTRAINT `squareOAuthStates_stateHash_unique` UNIQUE(`stateHash`)
);
--> statement-breakpoint
ALTER TABLE `productVariants` ADD `squareVariationId` varchar(255);--> statement-breakpoint
ALTER TABLE `productVariants` ADD `squareImportHash` varchar(64);--> statement-breakpoint
ALTER TABLE `products` ADD `squareItemId` varchar(255);--> statement-breakpoint
ALTER TABLE `products` ADD `squareImageUrl` varchar(1000);--> statement-breakpoint
ALTER TABLE `products` ADD `squareImportHash` varchar(64);--> statement-breakpoint
ALTER TABLE `products` ADD `squareImportedAt` timestamp;--> statement-breakpoint
ALTER TABLE `productVariants` ADD CONSTRAINT `productVariants_squareVariationId_unique` UNIQUE(`squareVariationId`);--> statement-breakpoint
ALTER TABLE `products` ADD CONSTRAINT `products_squareItemId_unique` UNIQUE(`squareItemId`);