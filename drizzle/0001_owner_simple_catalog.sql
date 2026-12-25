ALTER TABLE `productVariants` ADD `status` enum('active','archived') DEFAULT 'active';--> statement-breakpoint
ALTER TABLE `products` ADD `imageUrl` varchar(500);