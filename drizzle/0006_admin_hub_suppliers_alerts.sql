ALTER TABLE `customers` ADD `adminNotes` text;--> statement-breakpoint
ALTER TABLE `ownerNotifications` ADD `dedupeKey` varchar(255);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierName` varchar(255);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierUrl` varchar(1000);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierSku` varchar(100);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierCost` decimal(10,2);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierSalePrice` decimal(10,2);--> statement-breakpoint
ALTER TABLE `products` ADD `supplierSaleEndsAt` timestamp;--> statement-breakpoint
ALTER TABLE `products` ADD `trackStock` boolean DEFAULT false;--> statement-breakpoint
ALTER TABLE `products` ADD `lowStockThreshold` int DEFAULT 5;--> statement-breakpoint
ALTER TABLE `products` ADD `reorderQuantity` int DEFAULT 12;--> statement-breakpoint
ALTER TABLE `ownerNotifications` ADD CONSTRAINT `ownerNotifications_dedupeKey_unique` UNIQUE(`dedupeKey`);