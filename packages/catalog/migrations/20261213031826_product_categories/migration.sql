CREATE TABLE `product_categories` (
	`productId` text NOT NULL,
	`categoryId` text NOT NULL,
	CONSTRAINT `product_categories_pk` PRIMARY KEY(`productId`, `categoryId`),
	CONSTRAINT `fk_product_categories_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_product_categories_categoryId_categories_id_fk` FOREIGN KEY (`categoryId`) REFERENCES `categories`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `product_categories_category_id` ON `product_categories` (`categoryId`);