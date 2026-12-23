CREATE TABLE `bank_statement_lines` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`account_id` text NOT NULL,
	`posted_on` text NOT NULL,
	`amount` integer NOT NULL,
	`description` text NOT NULL,
	`import_hash` text NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`account_id`) REFERENCES `accounts`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bank_statement_lines_amount" CHECK(typeof(amount) = 'integer' AND amount <> 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bank_statement_lines_hash` ON `bank_statement_lines` (`org_id`,`account_id`,`import_hash`);--> statement-breakpoint
CREATE TABLE `commitments` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`pool_id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`amount` integer NOT NULL,
	`due_date` text NOT NULL,
	`approval_id` text NOT NULL,
	`cancelled_at` integer,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "commitments_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE INDEX `commitments_pool` ON `commitments` (`org_id`,`pool_id`);--> statement-breakpoint
CREATE TABLE `contributions` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`pool_id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`commitment_id` text,
	`amount` integer NOT NULL,
	`received_on` text NOT NULL,
	`method` text NOT NULL,
	`reference` text NOT NULL,
	`document_id` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`commitment_id`) REFERENCES `commitments`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`document_id`) REFERENCES `documents`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "contributions_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `contributions_reference` ON `contributions` (`org_id`,`method`,lower("reference"));--> statement-breakpoint
CREATE INDEX `contributions_pool` ON `contributions` (`org_id`,`pool_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `distribution_lines` (
	`org_id` text NOT NULL,
	`distribution_id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`quantity` integer NOT NULL,
	`gross` integer NOT NULL,
	`withholding` integer NOT NULL,
	PRIMARY KEY(`org_id`, `distribution_id`, `shareholder_id`),
	FOREIGN KEY (`org_id`,`distribution_id`) REFERENCES `distributions`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "distribution_lines_gross" CHECK(typeof(gross) = 'integer' AND gross > 0),
	CONSTRAINT "distribution_lines_withholding" CHECK(typeof(withholding) = 'integer' AND withholding >= 0)
);
--> statement-breakpoint
CREATE INDEX `distribution_lines_shareholder` ON `distribution_lines` (`org_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `investment_valuations` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`investment_id` text NOT NULL,
	`value` integer NOT NULL,
	`valued_on` text NOT NULL,
	`method` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`investment_id`) REFERENCES `investments`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "investment_valuations_value" CHECK(typeof(value) = 'integer' AND value >= 0)
);
--> statement-breakpoint
CREATE INDEX `investment_valuations_latest` ON `investment_valuations` (`org_id`,`investment_id`,`valued_on`);--> statement-breakpoint
CREATE TABLE `investments` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`pool_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`manager_membership_id` text,
	`start_date` text NOT NULL,
	`expected_end_date` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`manager_membership_id`) REFERENCES `memberships`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `investments_pool` ON `investments` (`org_id`,`pool_id`);--> statement-breakpoint
CREATE TABLE `payouts` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`source_id` text NOT NULL,
	`pool_id` text,
	`shareholder_id` text NOT NULL,
	`amount` integer NOT NULL,
	`due_on` text NOT NULL,
	`paid_on` text,
	`method` text,
	`reference` text,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payouts_amount" CHECK(typeof(amount) = 'integer' AND amount > 0)
);
--> statement-breakpoint
CREATE INDEX `payouts_due` ON `payouts` (`org_id`,`paid_on`,`due_on`);--> statement-breakpoint
CREATE INDEX `payouts_shareholder` ON `payouts` (`org_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `reconciliations` (
	`org_id` text NOT NULL,
	`statement_line_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`matched_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `statement_line_id`),
	FOREIGN KEY (`matched_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`statement_line_id`) REFERENCES `bank_statement_lines`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`entry_id`,`line_no`) REFERENCES `journal_lines`(`org_id`,`entry_id`,`line_no`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reconciliations_ledger` ON `reconciliations` (`org_id`,`entry_id`,`line_no`);--> statement-breakpoint
ALTER TABLE `distributions` ADD `pay_on` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `distributions` ADD `withholding_bp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `organizations` ADD `max_valuation_days` integer DEFAULT 90 NOT NULL;--> statement-breakpoint
CREATE INDEX `journal_lines_pool` ON `journal_lines` (`org_id`,`pool_id`);
--> statement-breakpoint
CREATE TRIGGER contributions_no_update BEFORE UPDATE ON contributions BEGIN SELECT RAISE(ABORT, 'record: contributions are kept'); END;
--> statement-breakpoint
CREATE TRIGGER contributions_no_delete BEFORE DELETE ON contributions BEGIN SELECT RAISE(ABORT, 'record: contributions are kept'); END;
--> statement-breakpoint
CREATE TRIGGER contributions_no_replace BEFORE INSERT ON contributions WHEN EXISTS (SELECT 1 FROM contributions WHERE org_id = NEW.org_id AND id = NEW.id) BEGIN SELECT RAISE(ABORT, 'record: contributions are kept'); END;
--> statement-breakpoint
CREATE TRIGGER investment_valuations_no_update BEFORE UPDATE ON investment_valuations BEGIN SELECT RAISE(ABORT, 'record: valuations are kept'); END;
--> statement-breakpoint
CREATE TRIGGER investment_valuations_no_delete BEFORE DELETE ON investment_valuations BEGIN SELECT RAISE(ABORT, 'record: valuations are kept'); END;
--> statement-breakpoint
CREATE TRIGGER investment_valuations_no_replace BEFORE INSERT ON investment_valuations WHEN EXISTS (SELECT 1 FROM investment_valuations WHERE org_id = NEW.org_id AND id = NEW.id) BEGIN SELECT RAISE(ABORT, 'record: valuations are kept'); END;
--> statement-breakpoint
CREATE TRIGGER commitments_only_cancel BEFORE UPDATE ON commitments
WHEN OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL OR NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.pool_id <> OLD.pool_id
  OR NEW.shareholder_id <> OLD.shareholder_id OR NEW.amount <> OLD.amount OR NEW.due_date <> OLD.due_date OR NEW.approval_id <> OLD.approval_id
BEGIN SELECT RAISE(ABORT, 'record: a commitment can only be cancelled'); END;
--> statement-breakpoint
CREATE TRIGGER commitments_no_delete BEFORE DELETE ON commitments BEGIN SELECT RAISE(ABORT, 'record: commitments are kept'); END;
--> statement-breakpoint
CREATE TRIGGER payouts_paid_once BEFORE UPDATE ON payouts
WHEN OLD.paid_on IS NOT NULL OR NEW.paid_on IS NULL OR NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.shareholder_id <> OLD.shareholder_id
  OR NEW.pool_id IS NOT OLD.pool_id OR NEW.amount <> OLD.amount OR NEW.kind <> OLD.kind OR NEW.source_id <> OLD.source_id
BEGIN SELECT RAISE(ABORT, 'record: already paid'); END;
--> statement-breakpoint
CREATE TRIGGER payouts_start_unpaid BEFORE INSERT ON payouts
WHEN NEW.paid_on IS NOT NULL OR EXISTS (SELECT 1 FROM payouts WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'record: a payout starts unpaid'); END;
--> statement-breakpoint
CREATE TRIGGER payouts_no_delete BEFORE DELETE ON payouts BEGIN SELECT RAISE(ABORT, 'record: payouts are kept'); END;
--> statement-breakpoint
CREATE TRIGGER distribution_lines_draft_only BEFORE INSERT ON distribution_lines
WHEN (SELECT status FROM distributions WHERE org_id = NEW.org_id AND id = NEW.distribution_id) IS NOT 'draft'
  OR EXISTS (SELECT 1 FROM distribution_lines WHERE org_id = NEW.org_id AND distribution_id = NEW.distribution_id AND shareholder_id = NEW.shareholder_id)
BEGIN SELECT RAISE(ABORT, 'distribution: lines are fixed'); END;
--> statement-breakpoint
CREATE TRIGGER distribution_lines_no_update BEFORE UPDATE ON distribution_lines BEGIN SELECT RAISE(ABORT, 'distribution: lines are fixed'); END;
--> statement-breakpoint
CREATE TRIGGER distribution_lines_no_delete BEFORE DELETE ON distribution_lines BEGIN SELECT RAISE(ABORT, 'distribution: lines are fixed'); END;
--> statement-breakpoint
CREATE TRIGGER distributions_exact BEFORE UPDATE ON distributions
WHEN OLD.status = 'draft' AND NEW.status = 'pending'
  AND (SELECT SUM(gross) FROM distribution_lines WHERE org_id = NEW.org_id AND distribution_id = NEW.id) IS NOT NEW.declared
BEGIN SELECT RAISE(ABORT, 'distribution: lines do not add up'); END;
--> statement-breakpoint
CREATE TRIGGER distributions_terms_fixed BEFORE UPDATE ON distributions
WHEN OLD.status <> 'draft' AND (NEW.pay_on <> OLD.pay_on OR NEW.withholding_bp <> OLD.withholding_bp)
BEGIN SELECT RAISE(ABORT, 'distribution: submitted content is fixed'); END;
--> statement-breakpoint
CREATE TRIGGER investments_pool_fixed BEFORE UPDATE ON investments
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.pool_id <> OLD.pool_id
BEGIN SELECT RAISE(ABORT, 'record: an investment stays in its fund'); END;
--> statement-breakpoint
CREATE TRIGGER pools_mode_fixed BEFORE UPDATE ON pools
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.kind <> OLD.kind OR NEW.ownership_mode <> OLD.ownership_mode
BEGIN SELECT RAISE(ABORT, 'record: how a fund is owned is fixed'); END;
--> statement-breakpoint
CREATE TRIGGER reconciliations_equal BEFORE INSERT ON reconciliations
WHEN NOT EXISTS (SELECT 1 FROM bank_statement_lines s JOIN journal_lines l ON l.org_id = s.org_id AND l.account_id = s.account_id
  JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
  WHERE s.org_id = NEW.org_id AND s.id = NEW.statement_line_id AND l.entry_id = NEW.entry_id AND l.line_no = NEW.line_no AND l.debit - l.credit = s.amount)
BEGIN SELECT RAISE(ABORT, 'record: the two lines do not match'); END;
