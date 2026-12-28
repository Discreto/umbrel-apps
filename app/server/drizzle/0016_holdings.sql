CREATE TABLE `holdings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account` text NOT NULL,
	`name` text NOT NULL,
	`ticker` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'fund' NOT NULL,
	`quantity_e8` integer NOT NULL,
	`price_e4` integer NOT NULL,
	`price_date` text NOT NULL,
	`cost_cents` integer,
	FOREIGN KEY (`account`) REFERENCES `accounts`(`account`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ix_holdings_account` ON `holdings` (`account`);