CREATE TABLE `valuations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`subject` text NOT NULL,
	`account` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`value_cents` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ux_valuations_day` ON `valuations` (`subject`,`account`,`date`);--> statement-breakpoint
INSERT INTO `valuations` (`subject`, `account`, `date`, `value_cents`) SELECT 'account', `account`, `manual_date`, `manual_balance_cents` FROM `accounts` WHERE `manual_balance_cents` IS NOT NULL AND `manual_date` IS NOT NULL;
