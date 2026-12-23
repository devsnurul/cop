CREATE TABLE `approval_decisions` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`request_id` text NOT NULL,
	`step_no` integer NOT NULL,
	`actor_id` text NOT NULL,
	`authority_id` text NOT NULL,
	`decision` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`authority_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`request_id`) REFERENCES `approval_requests`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `approval_decisions_actor` ON `approval_decisions` (`org_id`,`request_id`,`actor_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `approval_decisions_authority` ON `approval_decisions` (`org_id`,`request_id`,`authority_id`);--> statement-breakpoint
CREATE TABLE `approval_delegations` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`from_membership_id` text NOT NULL,
	`to_membership_id` text NOT NULL,
	`operation` text,
	`starts_at` integer NOT NULL,
	`ends_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`from_membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`to_membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `approval_delegations_to` ON `approval_delegations` (`org_id`,`to_membership_id`);--> statement-breakpoint
CREATE TABLE `approval_policies` (
	`org_id` text NOT NULL,
	`operation` text NOT NULL,
	`version` integer NOT NULL,
	`tiers_json` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `operation`, `version`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `approval_requests` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`operation` text NOT NULL,
	`payload_json` text NOT NULL,
	`steps_json` text NOT NULL,
	`subject_ids_json` text NOT NULL,
	`amount` integer,
	`status` text DEFAULT 'pending' NOT NULL,
	`current_step` integer DEFAULT 0 NOT NULL,
	`step_started_at` integer NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `approval_requests_status` ON `approval_requests` (`org_id`,`status`,`created_at`);--> statement-breakpoint
CREATE TRIGGER `approval_decisions_insert` BEFORE INSERT ON `approval_decisions` BEGIN
  SELECT RAISE(ABORT, 'approval: request is not pending')
  WHERE (SELECT status FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.request_id) IS NOT 'pending';
  SELECT RAISE(ABORT, 'approval: creator cannot decide')
  WHERE (SELECT created_by FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.request_id) IN (NEW.actor_id, NEW.authority_id);
  SELECT RAISE(ABORT, 'approval: person already counted')
  WHERE EXISTS (SELECT 1 FROM approval_decisions WHERE org_id = NEW.org_id AND (id = NEW.id OR (request_id = NEW.request_id
    AND (actor_id IN (NEW.actor_id, NEW.authority_id) OR authority_id IN (NEW.actor_id, NEW.authority_id)))));
END;--> statement-breakpoint
CREATE TRIGGER `approval_decisions_no_update` BEFORE UPDATE ON `approval_decisions` BEGIN SELECT RAISE(ABORT, 'approval: decisions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_decisions_no_delete` BEFORE DELETE ON `approval_decisions` BEGIN SELECT RAISE(ABORT, 'approval: decisions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_requests_fixed` BEFORE UPDATE ON `approval_requests`
WHEN OLD.status <> 'pending' OR NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.operation <> OLD.operation
  OR NEW.payload_json <> OLD.payload_json OR NEW.steps_json <> OLD.steps_json OR NEW.subject_ids_json <> OLD.subject_ids_json
  OR NEW.amount IS NOT OLD.amount OR NEW.created_by <> OLD.created_by OR NEW.created_at <> OLD.created_at OR NEW.current_step < OLD.current_step
BEGIN SELECT RAISE(ABORT, 'approval: request is fixed'); END;--> statement-breakpoint
CREATE TRIGGER `approval_requests_no_delete` BEFORE DELETE ON `approval_requests` BEGIN SELECT RAISE(ABORT, 'approval: request is fixed'); END;--> statement-breakpoint
CREATE TRIGGER `approval_requests_no_replace` BEFORE INSERT ON `approval_requests`
WHEN EXISTS (SELECT 1 FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'approval: request is fixed'); END;--> statement-breakpoint
CREATE TRIGGER `approval_policies_no_update` BEFORE UPDATE ON `approval_policies` BEGIN SELECT RAISE(ABORT, 'approval: policy versions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_policies_no_delete` BEFORE DELETE ON `approval_policies` BEGIN SELECT RAISE(ABORT, 'approval: policy versions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `approval_policies_no_replace` BEFORE INSERT ON `approval_policies`
WHEN EXISTS (SELECT 1 FROM approval_policies WHERE org_id = NEW.org_id AND operation = NEW.operation AND version = NEW.version)
BEGIN SELECT RAISE(ABORT, 'approval: policy versions are append-only'); END;
