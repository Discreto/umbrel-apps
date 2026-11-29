CREATE TABLE `subscription_link_dismissals` (
	`subscription_id` integer NOT NULL,
	`bank_key` text NOT NULL,
	PRIMARY KEY(`subscription_id`, `bank_key`),
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `subscriptions` ADD `origin` text DEFAULT 'bank' NOT NULL;--> statement-breakpoint
UPDATE `subscriptions` SET `origin` = 'manual' WHERE `key` IS NULL;
