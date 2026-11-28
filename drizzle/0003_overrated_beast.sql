CREATE TABLE `ops_events` (
	`id` text PRIMARY KEY NOT NULL,
	`level` text NOT NULL,
	`kind` text NOT NULL,
	`message` text NOT NULL,
	`created_at` integer NOT NULL,
	`acknowledged_at` integer
);
--> statement-breakpoint
CREATE TABLE `request_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`reset_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `account_recovery` (
	`owner` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	`used_at` integer
);
--> statement-breakpoint
CREATE TABLE `support_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`subject` text NOT NULL,
	`message` text NOT NULL,
	`context` text NOT NULL,
	`status` text NOT NULL,
	`reply` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `app_versions` (
	`owner` text NOT NULL,
	`app_id` text NOT NULL,
	`revision` integer NOT NULL,
	`payload` text NOT NULL,
	`saved_at` integer NOT NULL,
	PRIMARY KEY(`owner`, `app_id`, `revision`)
);
--> statement-breakpoint
ALTER TABLE `app_projects` ADD `archived_at` integer;--> statement-breakpoint
ALTER TABLE `app_projects` ADD `deleted_at` integer;--> statement-breakpoint
ALTER TABLE `ai_builds` ADD `candidate` text;--> statement-breakpoint
ALTER TABLE `ai_builds` ADD `requester_key` text;