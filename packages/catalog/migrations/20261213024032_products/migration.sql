CREATE TABLE `products` (
	`id` text PRIMARY KEY,
	`slug` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`createdAt` integer NOT NULL,
	`updatedAt` integer NOT NULL,
	`publishedAt` integer,
	CONSTRAINT "products_status" CHECK("status" in ('draft', 'published', 'archived'))
);
--> statement-breakpoint
CREATE TABLE `variants` (
	`id` text PRIMARY KEY,
	`productId` text NOT NULL,
	`price` integer,
	`compareAtPrice` integer,
	`fulfilment` text DEFAULT 'physical' NOT NULL,
	`stock` integer,
	`available` integer DEFAULT true NOT NULL,
	`createdAt` integer NOT NULL,
	CONSTRAINT `fk_variants_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE,
	CONSTRAINT "variants_fulfilment" CHECK("fulfilment" in ('physical', 'digital'))
);
--> statement-breakpoint
CREATE INDEX `variants_product_id` ON `variants` (`productId`);