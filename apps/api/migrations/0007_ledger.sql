CREATE TABLE `account_mappings` (
	`org_id` text NOT NULL,
	`event_key` text NOT NULL,
	`account_id` text NOT NULL,
	PRIMARY KEY(`org_id`, `event_key`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`account_id`) REFERENCES `accounts`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `accounts_code` ON `accounts` (`org_id`,`code`);--> statement-breakpoint
CREATE TABLE `distributions` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text NOT NULL,
	`record_date` text NOT NULL,
	`declared` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "distributions_declared" CHECK(typeof(declared) = 'integer' AND declared > 0)
);
--> statement-breakpoint
CREATE INDEX `distributions_target` ON `distributions` (`org_id`,`target_type`,`target_id`,`status`);--> statement-breakpoint
CREATE TABLE `financial_periods` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`reopen_approval_id` text,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "financial_periods_dates" CHECK(start_date <= end_date)
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`org_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`response_json` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `actor_id`, `key`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`entry_no` integer NOT NULL,
	`period_id` text NOT NULL,
	`entry_date` text NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`source_type` text NOT NULL,
	`source_id` text NOT NULL,
	`reversal_of` text,
	`idempotency_key` text NOT NULL,
	`description` text NOT NULL,
	`created_by` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`period_id`) REFERENCES `financial_periods`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`reversal_of`) REFERENCES `journal_entries`(`org_id`,`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_no` ON `journal_entries` (`org_id`,`entry_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_key` ON `journal_entries` (`org_id`,`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `journal_entries_reversal` ON `journal_entries` (`org_id`,`reversal_of`);--> statement-breakpoint
CREATE TABLE `journal_lines` (
	`org_id` text NOT NULL,
	`entry_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`account_id` text NOT NULL,
	`pool_id` text,
	`investment_id` text,
	`shareholder_id` text,
	`debit` integer DEFAULT 0 NOT NULL,
	`credit` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`org_id`, `entry_id`, `line_no`),
	FOREIGN KEY (`org_id`,`entry_id`) REFERENCES `journal_entries`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`account_id`) REFERENCES `accounts`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "journal_lines_debit" CHECK(typeof(debit) = 'integer' AND debit >= 0),
	CONSTRAINT "journal_lines_credit" CHECK(typeof(credit) = 'integer' AND credit >= 0),
	CONSTRAINT "journal_lines_one_side" CHECK((debit > 0) <> (credit > 0))
);
--> statement-breakpoint
CREATE INDEX `journal_lines_account` ON `journal_lines` (`org_id`,`account_id`);--> statement-breakpoint
CREATE TABLE `pool_unit_transactions` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`pool_id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`delta_units` integer NOT NULL,
	`kind` text NOT NULL,
	`effective_date` text NOT NULL,
	`source_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`pool_id`) REFERENCES `pools`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pool_units_delta" CHECK(typeof(delta_units) = 'integer' AND delta_units <> 0)
);
--> statement-breakpoint
CREATE INDEX `pool_units_holder` ON `pool_unit_transactions` (`org_id`,`pool_id`,`shareholder_id`);--> statement-breakpoint
CREATE TABLE `pools` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`kind` text NOT NULL,
	`ownership_mode` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `share_classes` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`authorized_shares` integer NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`) REFERENCES `organizations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "share_classes_authorized" CHECK(typeof(authorized_shares) = 'integer' AND authorized_shares > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `share_classes_name` ON `share_classes` (`org_id`,`name`);--> statement-breakpoint
CREATE TABLE `share_transactions` (
	`org_id` text NOT NULL,
	`id` text NOT NULL,
	`share_class_id` text NOT NULL,
	`shareholder_id` text NOT NULL,
	`delta_shares` integer NOT NULL,
	`kind` text NOT NULL,
	`effective_date` text NOT NULL,
	`approval_id` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`org_id`, `id`),
	FOREIGN KEY (`org_id`,`share_class_id`) REFERENCES `share_classes`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`shareholder_id`) REFERENCES `shareholders`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`org_id`,`approval_id`) REFERENCES `approval_requests`(`org_id`,`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "shares_delta" CHECK(typeof(delta_shares) = 'integer' AND delta_shares <> 0)
);
--> statement-breakpoint
CREATE INDEX `shares_holder` ON `share_transactions` (`org_id`,`share_class_id`,`shareholder_id`);
--> statement-breakpoint
CREATE TRIGGER je_insert_draft BEFORE INSERT ON journal_entries
WHEN NEW.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'ledger: entry must start as draft'); END;
--> statement-breakpoint
CREATE TRIGGER je_no_replace BEFORE INSERT ON journal_entries
WHEN EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.id AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND entry_no = NEW.entry_no AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND idempotency_key = NEW.idempotency_key AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND reversal_of = NEW.reversal_of AND status = 'posted')
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry already exists'); END;
--> statement-breakpoint
CREATE TRIGGER je_keys_fixed BEFORE UPDATE ON journal_entries
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.entry_no <> OLD.entry_no
  OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.reversal_of IS NOT OLD.reversal_of
BEGIN SELECT RAISE(ABORT, 'ledger: entry keys are fixed'); END;
--> statement-breakpoint
CREATE TRIGGER je_post_checks BEFORE UPDATE ON journal_entries
WHEN OLD.status = 'draft' AND NEW.status = 'posted'
BEGIN
  SELECT RAISE(ABORT, 'ledger: entry needs two lines')
  WHERE (SELECT COUNT(*) FROM journal_lines WHERE org_id = NEW.org_id AND entry_id = NEW.id) < 2;
  SELECT RAISE(ABORT, 'ledger: unbalanced')
  WHERE EXISTS (
    SELECT 1 FROM journal_lines WHERE org_id = NEW.org_id AND entry_id = NEW.id
    GROUP BY pool_id HAVING SUM(debit) <> SUM(credit)
  );
  SELECT RAISE(ABORT, 'ledger: period closed or date outside period')
  WHERE NOT EXISTS (
    SELECT 1 FROM financial_periods p WHERE p.org_id = NEW.org_id AND p.id = NEW.period_id
      AND p.status = 'open' AND NEW.entry_date BETWEEN p.start_date AND p.end_date
  );
  SELECT RAISE(ABORT, 'ledger: only a posted entry can be reversed')
  WHERE NEW.reversal_of IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.reversal_of AND status = 'posted'
  );
  SELECT RAISE(ABORT, 'ledger: reversal does not cancel the original')
  WHERE NEW.reversal_of IS NOT NULL AND EXISTS (
    SELECT 1 FROM journal_lines
    WHERE org_id = NEW.org_id AND entry_id IN (NEW.id, NEW.reversal_of)
    GROUP BY account_id, pool_id, investment_id, shareholder_id
    HAVING SUM(debit) <> SUM(credit)
  );
END;
--> statement-breakpoint
CREATE TRIGGER je_posted_no_update BEFORE UPDATE ON journal_entries
WHEN OLD.status = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER je_posted_no_delete BEFORE DELETE ON journal_entries
WHEN OLD.status = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER jl_posted_no_insert BEFORE INSERT ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER jl_posted_no_update BEFORE UPDATE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = OLD.org_id AND id = OLD.entry_id) = 'posted'
  OR (SELECT status FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER jl_posted_no_delete BEFORE DELETE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = OLD.org_id AND id = OLD.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;
--> statement-breakpoint
CREATE TRIGGER accounts_locked_update BEFORE UPDATE ON accounts
WHEN (NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.type <> OLD.type)
  AND EXISTS (SELECT 1 FROM journal_lines WHERE org_id = OLD.org_id AND account_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'ledger: account is in use'); END;
--> statement-breakpoint
CREATE TRIGGER accounts_locked_replace BEFORE INSERT ON accounts
WHEN EXISTS (SELECT 1 FROM journal_lines WHERE org_id = NEW.org_id AND account_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'ledger: account is in use'); END;
--> statement-breakpoint
CREATE TRIGGER periods_locked_update BEFORE UPDATE ON financial_periods
WHEN (NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date)
  AND (OLD.status = 'closed'
    OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = OLD.org_id AND period_id = OLD.id AND status = 'posted'))
BEGIN SELECT RAISE(ABORT, 'ledger: period is in use'); END;
--> statement-breakpoint
CREATE TRIGGER periods_reopen BEFORE UPDATE ON financial_periods
WHEN OLD.status = 'closed' AND NEW.status = 'open'
  AND (NEW.reopen_approval_id IS NULL OR NEW.reopen_approval_id IS OLD.reopen_approval_id)
BEGIN SELECT RAISE(ABORT, 'ledger: reopening needs a new approval'); END;
--> statement-breakpoint
CREATE TRIGGER periods_no_delete BEFORE DELETE ON financial_periods
WHEN OLD.status = 'closed'
BEGIN SELECT RAISE(ABORT, 'ledger: period is in use'); END;
--> statement-breakpoint
CREATE TRIGGER periods_no_replace BEFORE INSERT ON financial_periods
WHEN EXISTS (SELECT 1 FROM financial_periods WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'ledger: period already exists'); END;
--> statement-breakpoint
CREATE TRIGGER dist_insert BEFORE INSERT ON distributions
WHEN NEW.status <> 'draft'
  OR EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'distribution: must be a new draft'); END;
--> statement-breakpoint
CREATE TRIGGER dist_keys_fixed BEFORE UPDATE ON distributions
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id
BEGIN SELECT RAISE(ABORT, 'distribution: keys are fixed'); END;
--> statement-breakpoint
CREATE TRIGGER dist_content_fixed BEFORE UPDATE ON distributions
WHEN OLD.status <> 'draft' AND (NEW.target_type <> OLD.target_type OR NEW.target_id <> OLD.target_id
  OR NEW.record_date <> OLD.record_date OR NEW.declared <> OLD.declared)
BEGIN SELECT RAISE(ABORT, 'distribution: submitted content is fixed'); END;
--> statement-breakpoint
CREATE TRIGGER dist_transitions BEFORE UPDATE ON distributions
WHEN NEW.status <> OLD.status AND NOT (
  (OLD.status = 'draft' AND NEW.status IN ('pending','cancelled'))
  OR (OLD.status = 'pending' AND NEW.status IN ('approved','rejected','cancelled')))
BEGIN SELECT RAISE(ABORT, 'distribution: status change not allowed'); END;
--> statement-breakpoint
CREATE TRIGGER dist_submit BEFORE UPDATE ON distributions
WHEN OLD.status = 'draft' AND NEW.status = 'pending'
BEGIN
  SELECT RAISE(ABORT, 'distribution: another one is pending')
  WHERE EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id
    AND target_type = NEW.target_type AND target_id = NEW.target_id AND status = 'pending');
  SELECT RAISE(ABORT, 'distribution: holdings changed after the record date')
  WHERE (NEW.target_type = 'pool' AND EXISTS (SELECT 1 FROM pool_unit_transactions
      WHERE org_id = NEW.org_id AND pool_id = NEW.target_id AND effective_date > NEW.record_date))
    OR (NEW.target_type = 'share_class' AND EXISTS (SELECT 1 FROM share_transactions
      WHERE org_id = NEW.org_id AND share_class_id = NEW.target_id AND effective_date > NEW.record_date));
END;
--> statement-breakpoint
CREATE TRIGGER dist_no_delete BEFORE DELETE ON distributions
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'distribution: submitted records are kept'); END;
--> statement-breakpoint
CREATE TRIGGER pool_units_insert BEFORE INSERT ON pool_unit_transactions
BEGIN
  SELECT RAISE(ABORT, 'holdings: append-only')
  WHERE EXISTS (SELECT 1 FROM pool_unit_transactions WHERE org_id = NEW.org_id AND id = NEW.id);
  SELECT RAISE(ABORT, 'holdings: frozen by a pending distribution')
  WHERE EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id
    AND target_type = 'pool' AND target_id = NEW.pool_id AND status = 'pending');
  SELECT RAISE(ABORT, 'holdings: date is already settled')
  WHERE EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id
      AND target_type = 'pool' AND target_id = NEW.pool_id AND status = 'approved' AND record_date >= NEW.effective_date)
    OR EXISTS (SELECT 1 FROM financial_periods WHERE org_id = NEW.org_id AND status = 'closed'
      AND NEW.effective_date BETWEEN start_date AND end_date);
END;
--> statement-breakpoint
CREATE TRIGGER pool_units_not_negative AFTER INSERT ON pool_unit_transactions
WHEN NEW.delta_units < 0 AND (SELECT SUM(delta_units) FROM pool_unit_transactions
  WHERE org_id = NEW.org_id AND pool_id = NEW.pool_id AND shareholder_id = NEW.shareholder_id) < 0
BEGIN SELECT RAISE(ABORT, 'holdings: not enough units'); END;
--> statement-breakpoint
CREATE TRIGGER pool_units_no_update BEFORE UPDATE ON pool_unit_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;
--> statement-breakpoint
CREATE TRIGGER pool_units_no_delete BEFORE DELETE ON pool_unit_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;
--> statement-breakpoint
CREATE TRIGGER shares_insert BEFORE INSERT ON share_transactions
BEGIN
  SELECT RAISE(ABORT, 'holdings: append-only')
  WHERE EXISTS (SELECT 1 FROM share_transactions WHERE org_id = NEW.org_id AND id = NEW.id);
  SELECT RAISE(ABORT, 'holdings: frozen by a pending distribution')
  WHERE EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id
    AND target_type = 'share_class' AND target_id = NEW.share_class_id AND status = 'pending');
  SELECT RAISE(ABORT, 'holdings: date is already settled')
  WHERE EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id
      AND target_type = 'share_class' AND target_id = NEW.share_class_id AND status = 'approved' AND record_date >= NEW.effective_date)
    OR EXISTS (SELECT 1 FROM financial_periods WHERE org_id = NEW.org_id AND status = 'closed'
      AND NEW.effective_date BETWEEN start_date AND end_date);
END;
--> statement-breakpoint
CREATE TRIGGER shares_not_negative AFTER INSERT ON share_transactions
WHEN NEW.delta_shares < 0 AND (SELECT SUM(delta_shares) FROM share_transactions
  WHERE org_id = NEW.org_id AND share_class_id = NEW.share_class_id AND shareholder_id = NEW.shareholder_id) < 0
BEGIN SELECT RAISE(ABORT, 'holdings: not enough shares'); END;
--> statement-breakpoint
CREATE TRIGGER shares_no_update BEFORE UPDATE ON share_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;
--> statement-breakpoint
CREATE TRIGGER shares_no_delete BEFORE DELETE ON share_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;
--> statement-breakpoint
CREATE TRIGGER periods_no_overlap BEFORE INSERT ON financial_periods
WHEN EXISTS (SELECT 1 FROM financial_periods WHERE org_id = NEW.org_id AND start_date <= NEW.end_date AND end_date >= NEW.start_date)
BEGIN SELECT RAISE(ABORT, 'ledger: periods overlap'); END;
--> statement-breakpoint
CREATE TRIGGER shares_active_holder BEFORE INSERT ON share_transactions
WHEN NEW.delta_shares > 0 AND (SELECT status FROM shareholders WHERE org_id = NEW.org_id AND id = NEW.shareholder_id) IS NOT 'active'
BEGIN SELECT RAISE(ABORT, 'holdings: shareholder is not active'); END;
--> statement-breakpoint
CREATE TRIGGER shares_in_order BEFORE INSERT ON share_transactions
WHEN EXISTS (SELECT 1 FROM share_transactions WHERE org_id = NEW.org_id AND share_class_id = NEW.share_class_id
  AND shareholder_id = NEW.shareholder_id AND effective_date > NEW.effective_date)
BEGIN SELECT RAISE(ABORT, 'holdings: a later change exists'); END;
--> statement-breakpoint
CREATE TRIGGER shares_authorized AFTER INSERT ON share_transactions
WHEN NEW.delta_shares > 0 AND (SELECT SUM(delta_shares) FROM share_transactions WHERE org_id = NEW.org_id AND share_class_id = NEW.share_class_id)
  > (SELECT authorized_shares FROM share_classes WHERE org_id = NEW.org_id AND id = NEW.share_class_id)
BEGIN SELECT RAISE(ABORT, 'holdings: more than the authorized shares'); END;
--> statement-breakpoint
CREATE TRIGGER share_classes_fixed BEFORE UPDATE ON share_classes BEGIN SELECT RAISE(ABORT, 'holdings: share class is fixed'); END;
--> statement-breakpoint
CREATE TRIGGER pool_units_active_holder BEFORE INSERT ON pool_unit_transactions
WHEN NEW.delta_units > 0 AND (SELECT status FROM shareholders WHERE org_id = NEW.org_id AND id = NEW.shareholder_id) IS NOT 'active'
BEGIN SELECT RAISE(ABORT, 'holdings: shareholder is not active'); END;
--> statement-breakpoint
CREATE TRIGGER pool_units_in_order BEFORE INSERT ON pool_unit_transactions
WHEN EXISTS (SELECT 1 FROM pool_unit_transactions WHERE org_id = NEW.org_id AND pool_id = NEW.pool_id
  AND shareholder_id = NEW.shareholder_id AND effective_date > NEW.effective_date)
BEGIN SELECT RAISE(ABORT, 'holdings: a later change exists'); END;
