CREATE TABLE `agreements` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`title` text NOT NULL,
	`document_id` text NOT NULL,
	`document_version` integer NOT NULL,
	`signed_on` text NOT NULL,
	`effective_from` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`document_id`,`document_version`) REFERENCES `document_versions`(`org_id`,`document_id`,`version`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `agreements_shareholder` ON `agreements` (`org_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `document_reviews` (
	`org_id` text NOT NULL,
	`document_id` text NOT NULL,
	`version` integer NOT NULL,
	`result` text NOT NULL,
	`reason` text NOT NULL,
	`actor_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `document_id`, `version`),
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`document_id`,`version`) REFERENCES `document_versions`(`org_id`,`document_id`,`version`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `document_versions` (
	`org_id` text NOT NULL,
	`document_id` text NOT NULL,
	`version` integer NOT NULL,
	`r2_key` text NOT NULL,
	`sha256` text NOT NULL,
	`file_name` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`uploaded_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `document_id`, `version`),
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`document_id`) REFERENCES `documents`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`shareholder_id` text,
	`current_version` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `documents_shareholder` ON `documents` (`org_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `shareholder_representatives` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`relation` text NOT NULL,
	`share_bp` integer,
	`created_at` integer NOT NULL,
	`ended_at` integer,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shareholder_representatives_shareholder` ON `shareholder_representatives` (`org_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `shareholders` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`membership_id` text,
	`kind` text NOT NULL,
	`legal_name` text NOT NULL,
	`identity_number` text NOT NULL,
	`status` text NOT NULL,
	`approval_request_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`approval_request_id`) REFERENCES `approval_requests`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shareholders_membership` ON `shareholders` (`org_id`,`membership_id`) WHERE "shareholders"."status" <> 'rejected';--> statement-breakpoint
ALTER TABLE `approval_requests` ADD `reminded_at` integer;--> statement-breakpoint
CREATE INDEX `approval_requests_pending` ON `approval_requests` (`step_started_at`) WHERE "approval_requests"."status" = 'pending';--> statement-breakpoint
CREATE TRIGGER `shareholders_fixed` BEFORE UPDATE ON `shareholders`
WHEN OLD.status <> 'pending' OR NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.membership_id IS NOT OLD.membership_id OR NEW.kind <> OLD.kind
  OR NEW.legal_name <> OLD.legal_name OR NEW.identity_number <> OLD.identity_number OR NEW.approval_request_id <> OLD.approval_request_id
BEGIN SELECT RAISE(ABORT, 'shareholder: record is fixed'); END;--> statement-breakpoint
CREATE TRIGGER `shareholders_approved` BEFORE UPDATE OF `status` ON `shareholders`
WHEN NEW.status = 'active' AND (SELECT status FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.approval_request_id) IS NOT 'approved'
BEGIN SELECT RAISE(ABORT, 'shareholder: not approved'); END;--> statement-breakpoint
CREATE TRIGGER `document_versions_no_update` BEFORE UPDATE ON `document_versions` BEGIN SELECT RAISE(ABORT, 'document: versions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `document_versions_no_delete` BEFORE DELETE ON `document_versions` BEGIN SELECT RAISE(ABORT, 'document: versions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `document_versions_no_replace` BEFORE INSERT ON `document_versions`
WHEN EXISTS (SELECT 1 FROM document_versions WHERE org_id = NEW.org_id AND document_id = NEW.document_id AND version = NEW.version)
BEGIN SELECT RAISE(ABORT, 'document: versions are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `document_reviews_insert` BEFORE INSERT ON `document_reviews`
WHEN (SELECT uploaded_by FROM document_versions WHERE org_id = NEW.org_id AND document_id = NEW.document_id AND version = NEW.version) IS NEW.actor_id
  OR EXISTS (SELECT 1 FROM document_reviews WHERE org_id = NEW.org_id AND document_id = NEW.document_id AND version = NEW.version)
BEGIN SELECT RAISE(ABORT, 'document: review not allowed'); END;--> statement-breakpoint
CREATE TRIGGER `document_reviews_no_update` BEFORE UPDATE ON `document_reviews` BEGIN SELECT RAISE(ABORT, 'document: reviews are append-only'); END;--> statement-breakpoint
CREATE TRIGGER `document_reviews_no_delete` BEFORE DELETE ON `document_reviews` BEGIN SELECT RAISE(ABORT, 'document: reviews are append-only'); END;
