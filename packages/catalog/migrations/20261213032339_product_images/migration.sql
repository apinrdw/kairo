CREATE TABLE `product_images` (
	`id` text PRIMARY KEY,
	`productId` text NOT NULL,
	`key` text NOT NULL UNIQUE,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`alt` text DEFAULT '' NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `fk_product_images_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `variants` ADD `imageId` text REFERENCES product_images(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `product_images_product_id` ON `product_images` (`productId`);