CREATE TABLE `option_values` (
	`id` text PRIMARY KEY,
	`optionId` text NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `fk_option_values_optionId_options_id_fk` FOREIGN KEY (`optionId`) REFERENCES `options`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `options` (
	`id` text PRIMARY KEY,
	`productId` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	CONSTRAINT `fk_options_productId_products_id_fk` FOREIGN KEY (`productId`) REFERENCES `products`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `variant_option_values` (
	`variantId` text NOT NULL,
	`optionId` text NOT NULL,
	`optionValueId` text NOT NULL,
	CONSTRAINT `variant_option_values_pk` PRIMARY KEY(`variantId`, `optionId`),
	CONSTRAINT `fk_variant_option_values_variantId_variants_id_fk` FOREIGN KEY (`variantId`) REFERENCES `variants`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_variant_option_values_optionId_options_id_fk` FOREIGN KEY (`optionId`) REFERENCES `options`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_variant_option_values_optionValueId_option_values_id_fk` FOREIGN KEY (`optionValueId`) REFERENCES `option_values`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `variants` ADD `optionKey` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `option_values_option_label` ON `option_values` (`optionId`,`label`);--> statement-breakpoint
CREATE UNIQUE INDEX `options_product_name` ON `options` (`productId`,`name`);--> statement-breakpoint
CREATE INDEX `variant_option_values_value` ON `variant_option_values` (`optionValueId`);--> statement-breakpoint
CREATE UNIQUE INDEX `variants_product_option_key` ON `variants` (`productId`,`optionKey`);