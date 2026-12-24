CREATE TABLE `integrity_checks` (
	`checked_at` integer PRIMARY KEY NOT NULL,
	`problems_json` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invitations` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`token_hash` text NOT NULL,
	`role_id` text,
	`max_uses` integer NOT NULL,
	`uses` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`revoked_at` integer,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invitations_uses" CHECK("invitations"."uses" <= "invitations"."max_uses")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invitations_token_hash_unique` ON `invitations` (`token_hash`);--> statement-breakpoint
CREATE INDEX `invitations_latest` ON `invitations` (`org_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `plans` (
	`key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`max_members` integer NOT NULL,
	`max_funds` integer NOT NULL,
	`max_storage_bytes` integer NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`price` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `platform_announcements` (
	`id` text PRIMARY KEY NOT NULL,
	`org_id` text,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `platform_announcements_ends` ON `platform_announcements` (`ends_at`);--> statement-breakpoint
CREATE INDEX `platform_announcements_latest` ON `platform_announcements` (`created_at`,`id`);--> statement-breakpoint
ALTER TABLE `organizations` ADD `plan_key` text DEFAULT 'free' NOT NULL;--> statement-breakpoint
CREATE INDEX `organizations_created` ON `organizations` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `audit_events_active` ON `audit_events` (`created_at`,`actor_id`);--> statement-breakpoint
CREATE INDEX `audit_events_platform` ON `audit_events` (`created_at`,`id`) WHERE (org_id IS NULL OR action IN ('organization.suspended', 'organization.activated') OR (action >= 'platform.' AND action < 'platform/'));--> statement-breakpoint
CREATE INDEX `users_created` ON `users` (`created_at`,`id`);--> statement-breakpoint
-- Every organization starts on this plan. The limits are far above what the free Cloudflare plan can hold, so nobody is blocked.
INSERT INTO `plans` (`key`, `name`, `max_members`, `max_funds`, `max_storage_bytes`, `active`, `price`, `created_at`) VALUES ('free', 'Free', 1000, 200, 5368709120, 1, NULL, unixepoch() * 1000);--> statement-breakpoint
-- Plan limits. They run inside the batch that adds the row, so two requests at the same moment cannot both take the last place.
CREATE TRIGGER `plan_members_insert` AFTER INSERT ON `memberships` WHEN NEW.status = 'active' BEGIN
  SELECT RAISE(ABORT, 'plan: members') WHERE (SELECT COUNT(*) FROM memberships WHERE org_id = NEW.org_id AND status = 'active')
    > COALESCE((SELECT p.max_members FROM organizations o JOIN plans p ON p.key = o.plan_key WHERE o.id = NEW.org_id), 0);
END;--> statement-breakpoint
CREATE TRIGGER `plan_members_update` AFTER UPDATE OF `status` ON `memberships` WHEN NEW.status = 'active' AND OLD.status <> 'active' BEGIN
  SELECT RAISE(ABORT, 'plan: members') WHERE (SELECT COUNT(*) FROM memberships WHERE org_id = NEW.org_id AND status = 'active')
    > COALESCE((SELECT p.max_members FROM organizations o JOIN plans p ON p.key = o.plan_key WHERE o.id = NEW.org_id), 0);
END;--> statement-breakpoint
CREATE TRIGGER `plan_funds` AFTER INSERT ON `pools` WHEN NEW.kind = 'fund' BEGIN
  SELECT RAISE(ABORT, 'plan: funds') WHERE (SELECT COUNT(*) FROM pools WHERE org_id = NEW.org_id AND kind = 'fund')
    > COALESCE((SELECT p.max_funds FROM organizations o JOIN plans p ON p.key = o.plan_key WHERE o.id = NEW.org_id), 0);
END;--> statement-breakpoint
CREATE TRIGGER `plan_storage` AFTER INSERT ON `document_versions` BEGIN
  SELECT RAISE(ABORT, 'plan: storage') WHERE (SELECT SUM(size) FROM document_versions WHERE org_id = NEW.org_id)
    > COALESCE((SELECT p.max_storage_bytes FROM organizations o JOIN plans p ON p.key = o.plan_key WHERE o.id = NEW.org_id), 0);
END;
