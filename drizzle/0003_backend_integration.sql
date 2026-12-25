ALTER TABLE `orderItems` ADD `variantSnapshot` json;--> statement-breakpoint
ALTER TABLE `orderItems` ADD `personalization` json;--> statement-breakpoint
ALTER TABLE `orders` ADD `contactPhone` varchar(32);--> statement-breakpoint
ALTER TABLE `orders` ADD `fulfillmentMethod` varchar(20) DEFAULT 'shipping' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `fulfillmentDetails` json;--> statement-breakpoint
ALTER TABLE `orders` ADD `settingsSnapshot` json;--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `contactName` varchar(255);--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `contactEmail` varchar(320);--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `contactPhone` varchar(32);--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `orderNumber` varchar(50);--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `orderId` int;--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `alertStatus` varchar(30) DEFAULT 'not_configured';--> statement-breakpoint
ALTER TABLE `supportTickets` ADD `alertDetail` text;--> statement-breakpoint
ALTER TABLE `supportTickets` ADD CONSTRAINT `supportTickets_orderId_orders_id_fk` FOREIGN KEY (`orderId`) REFERENCES `orders`(`id`) ON DELETE set null ON UPDATE no action;