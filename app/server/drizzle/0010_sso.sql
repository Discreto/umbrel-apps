CREATE TABLE `oidc_links` (
	`issuer` text NOT NULL,
	`sub` text NOT NULL,
	`user_id` integer NOT NULL,
	`linked_at` integer NOT NULL,
	PRIMARY KEY(`issuer`, `sub`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `oidc_links_user` ON `oidc_links` (`user_id`,`issuer`);--> statement-breakpoint
ALTER TABLE `auth_sessions` ADD `via_sso` integer DEFAULT false NOT NULL;