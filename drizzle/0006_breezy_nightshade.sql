CREATE TABLE `author_profile_aliases` (
	`alias_id` text PRIMARY KEY NOT NULL,
	`author_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `author_aliases_target` ON `author_profile_aliases` (`author_id`);--> statement-breakpoint
CREATE TABLE `author_profiles` (
	`owner` text PRIMARY KEY NOT NULL,
	`id` text NOT NULL,
	`display_name` text NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `author_profiles_public_id` ON `author_profiles` (`id`);