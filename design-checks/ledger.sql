-- Integrity rules enforced by the database. Tested by ledger.test.mjs.
-- Only the columns the rules need are shown; DATABASE_DESIGN.md lists every table.
-- Moves into the API's migrations in Phase 5.

CREATE TABLE financial_periods (
  org_id TEXT NOT NULL, id TEXT NOT NULL,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  reopen_approval_id TEXT,
  CHECK (start_date <= end_date),
  PRIMARY KEY (org_id, id)
);

CREATE TABLE accounts (
  org_id TEXT NOT NULL, id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income','expense')),
  PRIMARY KEY (org_id, id), UNIQUE (org_id, code)
);

CREATE TABLE pools (
  org_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);

CREATE TABLE journal_entries (
  org_id TEXT NOT NULL, id TEXT NOT NULL,
  entry_no INTEGER NOT NULL,
  period_id TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted')),
  source_type TEXT NOT NULL, source_id TEXT NOT NULL,
  reversal_of TEXT,
  idempotency_key TEXT NOT NULL,
  description TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, entry_no),
  UNIQUE (org_id, idempotency_key),
  UNIQUE (org_id, reversal_of),
  FOREIGN KEY (org_id, period_id) REFERENCES financial_periods (org_id, id),
  FOREIGN KEY (org_id, reversal_of) REFERENCES journal_entries (org_id, id)
);

CREATE TABLE journal_lines (
  org_id TEXT NOT NULL, entry_id TEXT NOT NULL, line_no INTEGER NOT NULL,
  account_id TEXT NOT NULL,
  pool_id TEXT, investment_id TEXT, shareholder_id TEXT,
  debit INTEGER NOT NULL DEFAULT 0 CHECK (typeof(debit) = 'integer' AND debit >= 0),
  credit INTEGER NOT NULL DEFAULT 0 CHECK (typeof(credit) = 'integer' AND credit >= 0),
  original_currency TEXT, original_amount INTEGER, exchange_rate_e8 INTEGER,
  CHECK ((debit > 0) <> (credit > 0)),
  PRIMARY KEY (org_id, entry_id, line_no),
  FOREIGN KEY (org_id, entry_id) REFERENCES journal_entries (org_id, id),
  FOREIGN KEY (org_id, account_id) REFERENCES accounts (org_id, id),
  FOREIGN KEY (org_id, pool_id) REFERENCES pools (org_id, id)
);
CREATE INDEX journal_lines_account ON journal_lines (org_id, account_id);

CREATE TABLE guard (ok INTEGER NOT NULL CHECK (ok = 1));

-- Journal entries

CREATE TRIGGER je_insert_draft BEFORE INSERT ON journal_entries
WHEN NEW.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'ledger: entry must start as draft'); END;

-- INSERT OR REPLACE skips DELETE triggers, so every unique key is checked.
-- Separate EXISTS, not one OR: a single OR scans the organization's whole ledger.
CREATE TRIGGER je_no_replace BEFORE INSERT ON journal_entries
WHEN EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.id AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND entry_no = NEW.entry_no AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND idempotency_key = NEW.idempotency_key AND status = 'posted')
  OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = NEW.org_id AND reversal_of = NEW.reversal_of AND status = 'posted')
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry already exists'); END;

-- UPDATE OR REPLACE could otherwise move a draft onto a posted entry and erase it.
CREATE TRIGGER je_keys_fixed BEFORE UPDATE ON journal_entries
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.entry_no <> OLD.entry_no
  OR NEW.idempotency_key <> OLD.idempotency_key OR NEW.reversal_of IS NOT OLD.reversal_of
BEGIN SELECT RAISE(ABORT, 'ledger: entry keys are fixed'); END;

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

CREATE TRIGGER je_posted_no_update BEFORE UPDATE ON journal_entries
WHEN OLD.status = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;

CREATE TRIGGER je_posted_no_delete BEFORE DELETE ON journal_entries
WHEN OLD.status = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;

CREATE TRIGGER jl_posted_no_insert BEFORE INSERT ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;

CREATE TRIGGER jl_posted_no_update BEFORE UPDATE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = OLD.org_id AND id = OLD.entry_id) = 'posted'
  OR (SELECT status FROM journal_entries WHERE org_id = NEW.org_id AND id = NEW.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;

CREATE TRIGGER jl_posted_no_delete BEFORE DELETE ON journal_lines
WHEN (SELECT status FROM journal_entries WHERE org_id = OLD.org_id AND id = OLD.entry_id) = 'posted'
BEGIN SELECT RAISE(ABORT, 'ledger: posted entry is immutable'); END;

-- Accounts and periods that reports depend on

CREATE TRIGGER accounts_locked_update BEFORE UPDATE ON accounts
WHEN (NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.type <> OLD.type)
  AND EXISTS (SELECT 1 FROM journal_lines WHERE org_id = OLD.org_id AND account_id = OLD.id)
BEGIN SELECT RAISE(ABORT, 'ledger: account is in use'); END;

CREATE TRIGGER accounts_locked_replace BEFORE INSERT ON accounts
WHEN EXISTS (SELECT 1 FROM journal_lines WHERE org_id = NEW.org_id AND account_id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'ledger: account is in use'); END;

CREATE TRIGGER periods_locked_update BEFORE UPDATE ON financial_periods
WHEN (NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.start_date <> OLD.start_date OR NEW.end_date <> OLD.end_date)
  AND (OLD.status = 'closed'
    OR EXISTS (SELECT 1 FROM journal_entries WHERE org_id = OLD.org_id AND period_id = OLD.id AND status = 'posted'))
BEGIN SELECT RAISE(ABORT, 'ledger: period is in use'); END;

CREATE TRIGGER periods_reopen BEFORE UPDATE ON financial_periods
WHEN OLD.status = 'closed' AND NEW.status = 'open'
  AND (NEW.reopen_approval_id IS NULL OR NEW.reopen_approval_id IS OLD.reopen_approval_id)
BEGIN SELECT RAISE(ABORT, 'ledger: reopening needs a new approval'); END;

CREATE TRIGGER periods_no_delete BEFORE DELETE ON financial_periods
WHEN OLD.status = 'closed'
BEGIN SELECT RAISE(ABORT, 'ledger: period is in use'); END;

CREATE TRIGGER periods_no_replace BEFORE INSERT ON financial_periods
WHEN EXISTS (SELECT 1 FROM financial_periods WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'ledger: period already exists'); END;

-- Distributions: one submitted at a time per target, calculated on settled holdings

CREATE TABLE distributions (
  org_id TEXT NOT NULL, id TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('pool','share_class')),
  target_id TEXT NOT NULL,
  record_date TEXT NOT NULL,
  declared INTEGER NOT NULL CHECK (typeof(declared) = 'integer' AND declared > 0),
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending','approved','rejected','cancelled')),
  PRIMARY KEY (org_id, id)
);
CREATE INDEX distributions_target ON distributions (org_id, target_type, target_id, status);

CREATE TABLE pool_unit_transactions (
  org_id TEXT NOT NULL, id TEXT NOT NULL,
  pool_id TEXT NOT NULL, shareholder_id TEXT NOT NULL,
  delta_units INTEGER NOT NULL CHECK (typeof(delta_units) = 'integer' AND delta_units <> 0),
  effective_date TEXT NOT NULL,
  PRIMARY KEY (org_id, id),
  FOREIGN KEY (org_id, pool_id) REFERENCES pools (org_id, id)
);
CREATE INDEX pool_units_holder ON pool_unit_transactions (org_id, pool_id, shareholder_id);

CREATE TABLE share_transactions (
  org_id TEXT NOT NULL, id TEXT NOT NULL,
  share_class_id TEXT NOT NULL, shareholder_id TEXT NOT NULL,
  delta_shares INTEGER NOT NULL CHECK (typeof(delta_shares) = 'integer' AND delta_shares <> 0),
  effective_date TEXT NOT NULL,
  PRIMARY KEY (org_id, id)
);
CREATE INDEX shares_holder ON share_transactions (org_id, share_class_id, shareholder_id);

CREATE TRIGGER dist_insert BEFORE INSERT ON distributions
WHEN NEW.status <> 'draft'
  OR EXISTS (SELECT 1 FROM distributions WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'distribution: must be a new draft'); END;

CREATE TRIGGER dist_keys_fixed BEFORE UPDATE ON distributions
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id
BEGIN SELECT RAISE(ABORT, 'distribution: keys are fixed'); END;

CREATE TRIGGER dist_content_fixed BEFORE UPDATE ON distributions
WHEN OLD.status <> 'draft' AND (NEW.target_type <> OLD.target_type OR NEW.target_id <> OLD.target_id
  OR NEW.record_date <> OLD.record_date OR NEW.declared <> OLD.declared)
BEGIN SELECT RAISE(ABORT, 'distribution: submitted content is fixed'); END;

CREATE TRIGGER dist_transitions BEFORE UPDATE ON distributions
WHEN NEW.status <> OLD.status AND NOT (
  (OLD.status = 'draft' AND NEW.status IN ('pending','cancelled'))
  OR (OLD.status = 'pending' AND NEW.status IN ('approved','rejected','cancelled')))
BEGIN SELECT RAISE(ABORT, 'distribution: status change not allowed'); END;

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

CREATE TRIGGER dist_no_delete BEFORE DELETE ON distributions
WHEN OLD.status <> 'draft'
BEGIN SELECT RAISE(ABORT, 'distribution: submitted records are kept'); END;

-- Holdings: append-only, never negative, never backdated into settled history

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

CREATE TRIGGER pool_units_not_negative AFTER INSERT ON pool_unit_transactions
WHEN NEW.delta_units < 0 AND (SELECT SUM(delta_units) FROM pool_unit_transactions
  WHERE org_id = NEW.org_id AND pool_id = NEW.pool_id AND shareholder_id = NEW.shareholder_id) < 0
BEGIN SELECT RAISE(ABORT, 'holdings: not enough units'); END;

CREATE TRIGGER pool_units_no_update BEFORE UPDATE ON pool_unit_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;

CREATE TRIGGER pool_units_no_delete BEFORE DELETE ON pool_unit_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;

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

CREATE TRIGGER shares_not_negative AFTER INSERT ON share_transactions
WHEN NEW.delta_shares < 0 AND (SELECT SUM(delta_shares) FROM share_transactions
  WHERE org_id = NEW.org_id AND share_class_id = NEW.share_class_id AND shareholder_id = NEW.shareholder_id) < 0
BEGIN SELECT RAISE(ABORT, 'holdings: not enough shares'); END;

CREATE TRIGGER shares_no_update BEFORE UPDATE ON share_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;

CREATE TRIGGER shares_no_delete BEFORE DELETE ON share_transactions
BEGIN SELECT RAISE(ABORT, 'holdings: append-only'); END;

-- Approvals: never the creator, and each person counts once per request

CREATE TABLE approval_requests (
  org_id TEXT NOT NULL, id TEXT NOT NULL, created_by TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  PRIMARY KEY (org_id, id)
);

-- authority_id is whose authority is used: the actor, or the person who delegated to them.
CREATE TABLE approval_decisions (
  org_id TEXT NOT NULL, id TEXT NOT NULL, request_id TEXT NOT NULL, step_no INTEGER NOT NULL,
  actor_id TEXT NOT NULL, authority_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approve','reject')),
  PRIMARY KEY (org_id, id),
  UNIQUE (org_id, request_id, actor_id),
  UNIQUE (org_id, request_id, authority_id),
  FOREIGN KEY (org_id, request_id) REFERENCES approval_requests (org_id, id)
);

CREATE TRIGGER decisions_insert BEFORE INSERT ON approval_decisions
BEGIN
  SELECT RAISE(ABORT, 'approval: request is not pending')
  WHERE (SELECT status FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.request_id) IS NOT 'pending';
  SELECT RAISE(ABORT, 'approval: creator cannot decide')
  WHERE (SELECT created_by FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.request_id)
    IN (NEW.actor_id, NEW.authority_id);
  SELECT RAISE(ABORT, 'approval: person already counted')
  WHERE EXISTS (SELECT 1 FROM approval_decisions WHERE org_id = NEW.org_id
    AND (id = NEW.id OR (request_id = NEW.request_id
      AND (actor_id IN (NEW.actor_id, NEW.authority_id) OR authority_id IN (NEW.actor_id, NEW.authority_id)))));
END;

CREATE TRIGGER decisions_no_update BEFORE UPDATE ON approval_decisions
BEGIN SELECT RAISE(ABORT, 'approval: decisions are append-only'); END;

CREATE TRIGGER decisions_no_delete BEFORE DELETE ON approval_decisions
BEGIN SELECT RAISE(ABORT, 'approval: decisions are append-only'); END;

CREATE TRIGGER requests_creator_fixed BEFORE UPDATE ON approval_requests
WHEN NEW.org_id <> OLD.org_id OR NEW.id <> OLD.id OR NEW.created_by <> OLD.created_by
  OR (OLD.status <> 'pending' AND NEW.status <> OLD.status)
BEGIN SELECT RAISE(ABORT, 'approval: request is fixed'); END;

CREATE TRIGGER requests_no_replace BEFORE INSERT ON approval_requests
WHEN EXISTS (SELECT 1 FROM approval_requests WHERE org_id = NEW.org_id AND id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'approval: request is fixed'); END;
