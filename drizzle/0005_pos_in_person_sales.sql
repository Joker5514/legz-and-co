ALTER TABLE `orderItems` MODIFY COLUMN `productId` int;--> statement-breakpoint
ALTER TABLE `orders` MODIFY COLUMN `customerId` int;--> statement-breakpoint
ALTER TABLE `orderItems` ADD `customName` varchar(255);--> statement-breakpoint
ALTER TABLE `orders` ADD `channel` varchar(20) DEFAULT 'online' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `posMethod` varchar(30);--> statement-breakpoint
ALTER TABLE `orders` ADD `squareTerminalCheckoutId` varchar(255);--> statement-breakpoint
ALTER TABLE `orders` ADD `squareTerminalDeviceId` varchar(255);--> statement-breakpoint
ALTER TABLE `orders` ADD `squareTerminalStatus` varchar(30);--> statement-breakpoint
ALTER TABLE `orders` ADD `soldByUserId` int;--> statement-breakpoint
ALTER TABLE `orders` ADD `walkInName` varchar(255);--> statement-breakpoint
CREATE INDEX `orders_terminalCheckout_idx` ON `orders` (`squareTerminalCheckoutId`);--> statement-breakpoint
CREATE INDEX `orders_channel_idx` ON `orders` (`channel`,`createdAt`);