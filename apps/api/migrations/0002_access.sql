CREATE TABLE `membership_roles` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`membership_id` text NOT NULL,
	`role_id` text NOT NULL,
	`scope_type` text NOT NULL,
	`scope_id` text,
	`expires_at` integer,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`role_id`) REFERENCES `roles`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `membership_roles_member` ON `membership_roles` (`org_id`,`membership_id`);--> statement-breakpoint
CREATE TABLE `memberships` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`department` text,
	`joined_at` integer NOT NULL,
	`ended_at` integer,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `memberships_org_user` ON `memberships` (`org_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `memberships_user` ON `memberships` (`user_id`);--> statement-breakpoint
CREATE TABLE `organizations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`timezone` text DEFAULT 'Asia/Dhaka' NOT NULL,
	`require_mfa` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organizations_slug_unique` ON `organizations` (`slug`);--> statement-breakpoint
CREATE TABLE `permission_grants` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`membership_id` text NOT NULL,
	`permission` text NOT NULL,
	`effect` text NOT NULL,
	`scope_type` text NOT NULL,
	`scope_id` text,
	`conditions_json` text DEFAULT '{}' NOT NULL,
	`expires_at` integer,
	`granted_by` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`granted_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `permission_grants_member` ON `permission_grants` (`org_id`,`membership_id`);--> statement-breakpoint
CREATE TABLE `role_permissions` (
	`org_id` text NOT NULL,
	`role_id` text NOT NULL,
	`permission` text NOT NULL,
	`effect` text NOT NULL,
	`conditions_json` text DEFAULT '{}' NOT NULL,
	PRIMARY KEY(`org_id`, `role_id`, `permission`, `effect`),
	FOREIGN KEY (`org_id`,`role_id`) REFERENCES `roles`(`org_id`,`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `roles` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`system_key` text,
	`parent_role_id` text,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`parent_role_id`) REFERENCES `roles`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_org_name` ON `roles` (`org_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `roles_org_system_key` ON `roles` (`org_id`,`system_key`);