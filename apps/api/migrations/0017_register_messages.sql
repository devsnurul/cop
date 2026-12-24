PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_message_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text NOT NULL,
	`channel` text NOT NULL,
	`user_id` text,
	`person_id` text,
	`title` text NOT NULL,
	`status` text NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`person_id`) REFERENCES `people`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "message_deliveries_one" CHECK((user_id IS NULL) <> (person_id IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_message_deliveries`("id", "org_id", "channel", "user_id", "person_id", "title", "status", "error", "created_at") SELECT "id", "org_id", "channel", "user_id", NULL, "title", "status", "error", "created_at" FROM `message_deliveries`;--> statement-breakpoint
DROP TABLE `message_deliveries`;--> statement-breakpoint
ALTER TABLE `__new_message_deliveries` RENAME TO `message_deliveries`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `message_deliveries_org` ON `message_deliveries` (`org_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `message_services` ADD `register` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `people` ADD `no_messages` integer DEFAULT false NOT NULL;