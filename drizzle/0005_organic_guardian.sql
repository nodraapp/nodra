ALTER TABLE `public_apps` ADD `gallery_listed_at` integer;--> statement-breakpoint
ALTER TABLE `public_apps` ADD `gallery_description` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `public_apps` ADD `gallery_category` text DEFAULT 'Everyday tools' NOT NULL;--> statement-breakpoint
ALTER TABLE `public_apps` ADD `gallery_screens` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `public_apps_gallery_order` ON `public_apps` (`gallery_listed_at`,`id`);