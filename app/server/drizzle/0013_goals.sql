CREATE TABLE `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`target_cents` integer NOT NULL,
	`target_date` text DEFAULT '' NOT NULL,
	`account` text DEFAULT '' NOT NULL,
	`saved_cents` integer DEFAULT 0 NOT NULL
);
