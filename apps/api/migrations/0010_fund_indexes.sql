DROP INDEX `journal_lines_pool`;--> statement-breakpoint
CREATE INDEX `journal_lines_pool_sums` ON `journal_lines` (`org_id`,`pool_id`,`account_id`,`investment_id`,`shareholder_id`,`debit`,`credit`,`entry_id`);--> statement-breakpoint
CREATE INDEX `journal_lines_investment` ON `journal_lines` (`org_id`,`investment_id`);--> statement-breakpoint
CREATE INDEX `journal_entries_draft` ON `journal_entries` (`org_id`) WHERE status <> 'posted';