CREATE TABLE `accounts` (
	`account` text PRIMARY KEY NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'bank' NOT NULL,
	`manual_balance_cents` integer,
	`manual_date` text,
	`hidden` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`color` text DEFAULT '#888888' NOT NULL,
	`kind` text DEFAULT 'expense' NOT NULL,
	`fixed` integer DEFAULT false NOT NULL,
	`icon` text DEFAULT 'tag' NOT NULL,
	`parent_id` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_unique` ON `categories` (`name`);--> statement-breakpoint
CREATE TABLE `imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`filename` text DEFAULT '' NOT NULL,
	`bank` text DEFAULT '' NOT NULL,
	`imported_at` text NOT NULL,
	`added` integer DEFAULT 0 NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `merchant_domains` (
	`merchant` text PRIMARY KEY NOT NULL,
	`domain` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `mortgage_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`part_id` integer NOT NULL,
	`date` text NOT NULL,
	`type` text NOT NULL,
	`value_cents` integer DEFAULT 0 NOT NULL,
	`rate_bp` integer DEFAULT 0 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`part_id`) REFERENCES `mortgage_parts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `mortgage_parts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`principal_cents` integer NOT NULL,
	`rate_bp` integer NOT NULL,
	`type` text DEFAULT 'annuity' NOT NULL,
	`start_date` text NOT NULL,
	`term_months` integer DEFAULT 360 NOT NULL,
	`fixed_until` text,
	`extra_mode` text DEFAULT 'term' NOT NULL,
	`tax_relief_bp` integer DEFAULT 0 NOT NULL,
	`first_interest_cents` integer
);
--> statement-breakpoint
CREATE TABLE `rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pattern` text NOT NULL,
	`category_id` integer NOT NULL,
	`direction` text DEFAULT 'any' NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`builtin` integer DEFAULT false NOT NULL,
	`no_card` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscription_payers` (
	`subscription_id` integer NOT NULL,
	`year` integer NOT NULL,
	`payer` text NOT NULL,
	PRIMARY KEY(`subscription_id`, `year`),
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`key` text,
	`name` text NOT NULL,
	`amount_cents` integer,
	`period` text DEFAULT 'monthly' NOT NULL,
	`pay_day` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	`hidden` integer DEFAULT false NOT NULL,
	`ended` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_key_unique` ON `subscriptions` (`key`);--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`import_id` integer,
	`account` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`counterparty` text DEFAULT '' NOT NULL,
	`counter_iban` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`foreign_amount_cents` integer,
	`foreign_currency` text,
	`category_id` integer,
	`category_manual` integer DEFAULT false NOT NULL,
	`country` text,
	`country_manual` integer DEFAULT false NOT NULL,
	`trip_id` integer,
	`note` text DEFAULT '' NOT NULL,
	`transfer_id` integer,
	`balance_cents` integer,
	`pos` integer DEFAULT 0 NOT NULL,
	`hash` text NOT NULL,
	FOREIGN KEY (`import_id`) REFERENCES `imports`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`trip_id`) REFERENCES `trips`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `transactions_hash_unique` ON `transactions` (`hash`);--> statement-breakpoint
CREATE INDEX `ix_transactions_date` ON `transactions` (`date`);--> statement-breakpoint
CREATE INDEX `ix_transactions_account` ON `transactions` (`account`);--> statement-breakpoint
CREATE TABLE `trips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`country` text,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL
);
