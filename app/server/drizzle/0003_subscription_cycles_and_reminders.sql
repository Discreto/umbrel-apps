ALTER TABLE `subscriptions` ADD `interval_count` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `start_date` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `remind_days` integer;--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `catalog_id` text DEFAULT '' NOT NULL;