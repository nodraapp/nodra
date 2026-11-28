CREATE TABLE `ai_builds` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`project_id` text NOT NULL,
	`status` text NOT NULL,
	`payload` text NOT NULL,
	`provider_id` text,
	`artifact` text,
	`error` text,
	`cancel_requested` integer DEFAULT 0 NOT NULL,
	`input_tokens` integer DEFAULT 0 NOT NULL,
	`output_tokens` integer DEFAULT 0 NOT NULL,
	`cost_usd` real DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_builds_owner_day` ON `ai_builds` (`owner`,`created_at`);