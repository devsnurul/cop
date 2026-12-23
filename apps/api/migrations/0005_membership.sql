CREATE TABLE `application_messages` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`application_id` text NOT NULL,
	`author_id` text NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`application_id`) REFERENCES `membership_applications`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `application_messages_application` ON `application_messages` (`org_id`,`application_id`);--> statement-breakpoint
CREATE TABLE `membership_applications` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`user_id` text NOT NULL,
	`approval_request_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`approval_request_id`) REFERENCES `approval_requests`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `membership_applications_one_open` ON `membership_applications` (`org_id`,`user_id`) WHERE "membership_applications"."status" IN ('submitted', 'info_requested');--> statement-breakpoint
CREATE INDEX `membership_applications_user` ON `membership_applications` (`user_id`);