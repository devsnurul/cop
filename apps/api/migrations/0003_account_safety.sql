CREATE TABLE `account_recoveries` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`evidence_note` text,
	`approved_by_1` text,
	`approved_by_2` text,
	`stop_hash` text,
	`available_at` integer,
	`completed_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by_1`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`approved_by_2`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "account_recoveries_two_people" CHECK("account_recoveries"."approved_by_1" <> "account_recoveries"."approved_by_2" AND "account_recoveries"."approved_by_1" <> "account_recoveries"."user_id" AND "account_recoveries"."approved_by_2" <> "account_recoveries"."user_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_recoveries_stop_hash_unique` ON `account_recoveries` (`stop_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `account_recoveries_one_open` ON `account_recoveries` (`user_id`) WHERE "account_recoveries"."status" IN ('requested', 'waiting');--> statement-breakpoint
CREATE INDEX `account_recoveries_due` ON `account_recoveries` (`status`,`available_at`);--> statement-breakpoint
CREATE TABLE `email_changes` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`old_email` text NOT NULL,
	`new_email` text NOT NULL,
	`confirm_hash` text NOT NULL,
	`cancel_hash` text NOT NULL,
	`status` text NOT NULL,
	`confirmed_at` integer,
	`available_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `email_changes_confirm_hash_unique` ON `email_changes` (`confirm_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_changes_cancel_hash_unique` ON `email_changes` (`cancel_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `email_changes_one_pending` ON `email_changes` (`user_id`) WHERE "email_changes"."status" = 'pending';--> statement-breakpoint
CREATE INDEX `email_changes_due` ON `email_changes` (`status`,`available_at`);--> statement-breakpoint
CREATE TABLE `guard` (
	`ok` integer NOT NULL,
	CONSTRAINT "guard_ok" CHECK("guard"."ok" = 1)
);
--> statement-breakpoint
CREATE TABLE `platform_admins` (
	`user_id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `users` ADD `mfa_setup_required` integer DEFAULT false NOT NULL;