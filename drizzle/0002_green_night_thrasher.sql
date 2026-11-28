CREATE TABLE `public_apps` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`app_id` text NOT NULL,
	`name` text NOT NULL,
	`payload` text NOT NULL,
	`revision` integer NOT NULL,
	`source_revision` integer NOT NULL,
	`include_starting_data` integer DEFAULT 0 NOT NULL,
	`published_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `public_apps_owner_app` ON `public_apps` (`owner`,`app_id`);