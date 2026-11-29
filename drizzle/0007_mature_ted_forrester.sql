CREATE TABLE `market_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`seller_owner` text,
	`name` text NOT NULL,
	`payload` text,
	`revision` integer,
	`payer` text NOT NULL,
	`recipient` text NOT NULL,
	`amount_units` text NOT NULL,
	`quote_payload` text,
	`min_block` text NOT NULL,
	`status` text NOT NULL,
	`submitted_hash` text,
	`tx_hash` text,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`paid_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_orders_transaction` ON `market_orders` (`tx_hash`);--> statement-breakpoint
CREATE INDEX `market_orders_owner` ON `market_orders` (`owner`,`created_at`);--> statement-breakpoint
CREATE INDEX `market_orders_seller` ON `market_orders` (`seller_owner`,`paid_at`);--> statement-breakpoint
CREATE TABLE `market_publications` (
	`owner` text NOT NULL,
	`app_id` text NOT NULL,
	`order_id` text,
	`paid_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `app_id`)
);
--> statement-breakpoint
CREATE TABLE `market_purchases` (
	`owner` text NOT NULL,
	`public_id` text NOT NULL,
	`seller_owner` text NOT NULL,
	`order_id` text NOT NULL,
	`name` text NOT NULL,
	`payload` text NOT NULL,
	`revision` integer NOT NULL,
	`paid_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `public_id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `market_purchase_order` ON `market_purchases` (`order_id`);--> statement-breakpoint
CREATE TABLE `market_wallets` (
	`owner` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`verified_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `wallet_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`address` text NOT NULL,
	`message` text NOT NULL,
	`expires_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE INDEX `wallet_challenges_owner` ON `wallet_challenges` (`owner`);--> statement-breakpoint
ALTER TABLE `public_apps` ADD `access_mode` text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE `public_apps` ADD `price_units` text DEFAULT '0' NOT NULL;--> statement-breakpoint
ALTER TABLE `public_apps` ADD `payout_address` text;