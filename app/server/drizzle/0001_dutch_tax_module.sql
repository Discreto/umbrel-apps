CREATE TABLE `tax_blobs` (
	`id` text PRIMARY KEY NOT NULL,
	`bytes` blob NOT NULL
);
--> statement-breakpoint
CREATE TABLE `tax_kv` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
