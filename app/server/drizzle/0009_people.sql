ALTER TABLE `auth_recovery_codes` ADD `user_id` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD `user_id` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `auth_user` ADD `role` text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE `auth_user` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `auth_user` ADD `data_key` text;--> statement-breakpoint
ALTER TABLE `security_events` ADD `user_id` integer;--> statement-breakpoint
UPDATE `auth_user` SET `role` = 'admin' WHERE `id` = (SELECT MIN(`id`) FROM `auth_user`);
