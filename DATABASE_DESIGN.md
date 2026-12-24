# Database Design

Status: proposed (Phase 1). Once implemented, the Drizzle schema and its migrations become the source of truth, and this file explains the reasoning.

## 1. Conventions

| Topic | Rule |
|---|---|
| Engine | Cloudflare D1 (SQLite). One database per environment, shared by all organizations. |
| IDs | `TEXT`, UUIDv7, generated in the API |
| Tenant key | Every organization-owned table has `org_id NOT NULL` and primary key `(org_id, id)` |
| Tenant links | Foreign keys between tenant tables are composite: `(org_id, x_id) → x(org_id, id)`. A row cannot point at another organization's row. |
| Money | `INTEGER` minor units (poisha), with `CHECK(typeof(x) = 'integer')` |
| Units and shares | `INTEGER`. Pool units are stored in millionths. |
| Percentages | Never stored as the basis of a calculation. Derived from units or shares. Rates are integer basis points. |
| Exchange rates | `INTEGER`, scaled by 10^8, stored on the row that used them |
| Time | `INTEGER` Unix milliseconds, UTC. Accounting dates are `TEXT` `YYYY-MM-DD` in the organization's timezone. |
| JSON | Only for metadata and policy conditions, validated by Zod. Never for amounts that are summed. |

`*` marks an append-only table: `UPDATE` and `DELETE` are blocked by triggers.

`(org)` means the table has the tenant key described above. `created_at` exists on every table and is not repeated.

## 2. Tables

### Identity (global, no tenant)

| Table | Main columns |
|---|---|
| `users` | email (unique, normalized), name, email_verified, status (`active`/`deactivated`), mfa_setup_required (unused since 2FA became optional); timezone and locale come later |
| `auth_accounts` | user_id, provider, provider_subject, password_hash; unique (provider, provider_subject) |
| `sessions` | user_id, token_hash, expires_at, mfa_verified_at, verified_at (last password or 2FA check), ip, user_agent. Ending a session deletes it. |
| `verifications` | identifier_hash, value, expires_at. Deleted when used. |
| `sign_in_codes` | code_hash, session_id, redirect_uri, code_challenge, expires_at. For the mobile app. Deleted when used, and with the browser's session. |
| `totp_credentials` | user_id, secret_ciphertext (starts with its key version), confirmed_at, last_used_step |
| `recovery_codes` | user_id, code_hash, used_at |
| `attempt_locks` | key (`mfa:` user or `password:` email hash), failed_count, locked_until |
| `email_changes` | user_id, old_email, new_email, confirm_hash, cancel_hash, status, confirmed_at, available_at; one pending per user |
| `login_attempts` | email_hash (keyed), ip, outcome. Deleted after 90 days. |
| `account_recoveries` | user_id, status, evidence_note, approved_by_1, approved_by_2 (must be two people, neither the user), stop_hash, available_at, completed_at |

### Organizations and access

| Table | Main columns |
|---|---|
| `organizations` | name, slug, legal_type, status, base_currency, timezone, fiscal_year_start, require_mfa (off by default), plan_key (`free` by default), kind, features_json (which pages it shows, never a permission) |
| `plans` | key, name, max_members, max_funds, max_storage_bytes, active, price (poisha, may be null). Never deleted. |
| `invitations` (org) | token_hash (unique), role_id, max_uses, uses, expires_at, revoked_at, created_by |
| `api_keys` (org) | user_id, name, key_hash (unique), prefix, scope (`read`/`draft`), expires_at, last_used_at, refused_at, revoked_at. The two use times change at most once a minute. |
| `oauth_clients` | AI apps that registered themselves. Deleted after an hour if nobody connected them, and a trigger allows at most 100 of those. |
| `oauth_consents` (org) | client_id, user_id, scopes, last_used_at; one per app, person and organization. Deleting it stops the app's tokens. |
| `oauth_access_tokens`, `oauth_refresh_tokens` (org) | client_id, user_id, token_hash (unique), scopes, resources, expires_at |
| `oauth_resources`, `oauth_client_resources` | what a token may be used for. Only the MCP address. |
| `org_policies` (org) | key, value_json, version (2FA enforcement, retention, maximum valuation age) |
| `memberships` (org) | user_id, status, department, joined_at, ended_at; unique (org_id, user_id) |
| `membership_applications` (org) | user_id, approval_request_id, status; one open per person. The approval holds the reviewer and reason. |
| `application_messages` (org) | application_id, author_id, body |
| `roles` (org) | name, system_key, parent_role_id |
| `role_permissions` (org) | role_id, permission, effect (`allow`/`deny`), conditions_json |
| `membership_roles` (org) | membership_id, role_id, scope_type, scope_id, expires_at |
| `permission_grants` (org) | membership_id, permission, effect, scope_type, scope_id, conditions_json, expires_at, granted_by, reason |
| `platform_admins` | user_id |
| `platform_access_grants` | platform_admin_id, org_id, scope, justification, approved_by, expires_at, revoked_at |

### Shareholders and organization ownership

| Table | Main columns |
|---|---|
| `shareholders` (org) | membership_id (nullable), kind (person/entity), legal_name, identity_number, status, approval_request_id. Fixed by a trigger, and active only after approval. |
| `shareholder_representatives` (org) | shareholder_id, kind (nominee/authorized), name, relation, share_bp, ended_at |
| `agreements` (org) | shareholder_id, title, document_id and document_version (the exact signed file), signed_on, effective_from |
| `share_classes` (org) | name, authorized_shares, par_value, votes_per_share |
| `share_transactions`* (org) | share_class_id, shareholder_id, delta_shares, kind (issue/transfer/cancel), effective_date, counterparty_tx_id, approval_id |

Holdings on any date are `SUM(delta_shares) WHERE effective_date <= ?`. No "current ownership" column exists, so nothing can be overwritten.

### Pools and investments

A **pool** is anything a shareholder holds units in. See [ADR-0005](ADR/0005-pools-and-units.md).

| Table | Main columns |
|---|---|
| `pools` (org) | name, kind (`fund`/`direct`), ownership_mode (`fixed`/`dynamic`) |
| `pool_unit_transactions`* (org) | pool_id, shareholder_id, delta_units (millionths), kind, effective_date, source_id |
| `investments` (org) | pool_id, category (text), name, manager_membership_id, start_date, expected_end_date. Status is worked out from the ledger. |
| `investment_valuations`* (org) | investment_id, value, valued_on, method |

A fund's value is never stored. It is added up from posted entries each time, so it can't disagree with the ledger.

### Capital and payments

| Table | Main columns |
|---|---|
| `commitments` (org) | pool_id, shareholder_id, amount, due_date, approval_id, cancelled_at. A capital call is one approval request that creates several. |
| `contributions`* (org) | pool_id, shareholder_id, commitment_id, amount, received_on, method, reference, document_id. Exists only once verified. Unique (org_id, method, reference). |
| `payouts` (org) | kind (`withdrawal`/`capital_return`/`distribution`), source_id, pool_id, shareholder_id, amount, due_on, paid_on, method, reference. All money owed to shareholders. |

Online payments are planned for after v1.0.0. They will add tables for connections, payments, provider events and refunds.

### Accounting

| Table | Main columns |
|---|---|
| `accounts` (org) | code, name, type (asset/liability/equity/income/expense) |
| `account_mappings` (org) | event_key, account_id (which account each business event posts to) |
| `financial_periods` (org) | start_date, end_date, status (`open`/`closed`), reopen_approval_id. The audit log holds who closed it. |
| `journal_entries` (org) | see section 3 |
| `journal_lines` (org) | see section 3 |
| `bank_statement_lines` (org) | account_id, posted_on, amount, description, import_hash; unique (org_id, account_id, import_hash) |
| `reconciliations` (org) | statement_line_id, entry_id, line_no, matched_by |

Receivables, payables, expenses and income are journal entries on mapped accounts, with `source_type` and `source_id` pointing at the business record. They are not separate ledgers.

### Distributions

| Table | Main columns |
|---|---|
| `distributions` (org) | target_type (`pool`/`share_class`), target_id, record_date, pay_on, declared, status |
| `distribution_lines` (org) | distribution_id, shareholder_id, quantity, gross, withholding. The net is worked out. |

### Clubs and associations

See [ADR-0012](ADR/0012-clubs-on-the-same-platform.md). Migration `0015_clubs.sql`.

| Table | Main columns |
|---|---|
| `people` (org) | member_no (unique), name, category, status, joined_on, left_on, phone, email, born_on, contact, membership_id (unique, may be null). Never deleted, 1,000 at most. |
| `fee_plans` (org) | name (unique), amount, period, active |
| `dues` (org) | plan_id, person_id, period_start, due_on, amount, owed; one per plan, person and period |
| `due_waivers`* (org) | due_id, amount, request_id, reason; one per fee |
| `club_money`* (org) | kind (`fees`/`income`/`spending`), account_id, person_id (fees only), event_id, amount, date, method, reference, description |
| `due_payments`* (org) | money_id, due_id, amount |
| `club_money_reversals`* (org) | money_id, request_id, date, reason; one per record |
| `teams`, `team_players` (org) | name, sport, season, active; person_id, position, shirt_no, captain |
| `events`, `event_people` (org) | title, kind, starts_at, ends_at, team_id, match_json, scores, cancelled_at; person_id, reply, attended |
| `committee_posts` (org) | title, person_id, starts_on, ends_on |

`dues.owed` is the only calculated amount that is stored. Without it, every list of unpaid fees would read all old paid ones. Only triggers change it, any other value is refused, and the daily check compares it with the payments and waivers.

### Approvals

| Table | Main columns |
|---|---|
| `approval_policies`* (org) | operation, version, tiers_json (amount limits, each with its steps: role, required count, deadline), request_id. The highest version is in force. |
| `approval_requests` (org) | operation, payload_json (the exact content, fixed by a trigger, so no separate hash), steps_json, subject_ids_json, amount, status, current_step, step_started_at, reminded_at, created_by |
| `approval_decisions`* (org) | request_id, step_no, actor_id, authority_id, decision, reason; unique (request_id, actor_id) and (request_id, authority_id) |
| `approval_delegations` (org) | from_membership_id, to_membership_id, operation, starts_at, ends_at |

### Documents, notifications, audit, operations

| Table | Main columns |
|---|---|
| `documents` (org) | kind, title, shareholder_id (null for the organization), current_version. Retention columns wait for Q6. |
| `document_versions`* (org) | document_id, version, r2_key, sha256, file_name, mime, size, uploaded_by |
| `document_reviews`* (org) | document_id, version, result, reason, actor_id. One per version, never by the uploader. |
| `document_scans`* (org) | Planned, once a scanner is chosen: document_id, version, scanner, result |
| `notifications` | user_id, org_id, kind, title, path, created_at, read_at |
| `account_notices` | user_id, title, body, read_at. Security notices, kept here only when the site cannot send email. |
| `notification_opt_outs` | user_id, kind (kinds this person does not want by email) |
| `message_services` (org) | channel (email or sms), provider, sender, account, secret_ciphertext, key_hint, kinds_json, daily_limit, enabled, register (also to people without an account) |
| `message_deliveries` (org) | One row for each message to one person: channel, user_id or person_id, title, status, error. Written before sending, so nothing is sent twice. No address or number. Deleted after 90 days. |
| `user_phones` | user_id, phone. The number a person gave for SMS. |
| `announcements` (org) | title, body, created_by |
| `platform_announcements` | org_id (null for everyone), title, body, starts_at, ends_at, created_by |
| `integrity_checks` | result of each daily check. Deleted after 90 days. |
| `audit_events`* | org_id (nullable), actor_type, actor_id, action, resource_type, resource_id, result, request_id, ip, metadata_json |
| `outbox` | topic, payload_json, status, attempts, available_at |
| `idempotency_keys` | actor_id, org_id, key, request_hash, response_json, expires_at; unique (actor_id, key) |
| `guard` | `ok INTEGER NOT NULL CHECK(ok = 1)`; see section 4 |

`authority_id` is the person whose authority is used: the actor, or whoever delegated to them.

One commitment can have many contributions. Its outstanding amount is calculated from verified contributions, not stored.

## 3. Rules enforced by the database

The API checks these rules first so it can return good errors. The database enforces them again, so an API bug cannot corrupt the records.

The SQL is in [design-checks/ledger.sql](design-checks/ledger.sql), and [design-checks/ledger.test.mjs](design-checks/ledger.test.mjs) tests it. Migration `0007_ledger.sql` installs the same triggers, and an API test fails if the two copies ever differ. Seven more triggers there refuse overlapping periods, shares above the authorized number, holders who are not approved, and changes dated before a holder's latest one.

| Area | Enforced |
|---|---|
| Entries | Start as drafts. Post only if they balance in total and per pool, have two or more lines, and fall inside an open period. |
| Posted entries | Cannot be edited, deleted, replaced or added to. Entry keys never change, even on drafts. |
| Reversals | Allowed once, only for a posted entry, and must cancel it exactly by account, pool, investment and shareholder |
| Accounts | Type is locked once the account is used |
| Periods | Dates are locked once used or closed. Reopening needs a new approval ID each time. |
| Holdings | Append-only, never negative, never backdated into settled history |
| Distributions | One pending per target. Content is locked after submission. Holdings are frozen while one is pending. |
| Approvals | The creator can never decide, directly or through delegation. Each person counts once per request, across all steps. |
| Club fees and money | Append-only. A payment covers fees of one person only, never more than is owed. A payment reference is used once, unless the first record was reversed. A reversal happens once, and what it paid is owed again. |
| Plan limits | Adding or reactivating a member, adding a fund and saving a file version fail once the organization's plan is full. Two requests at the same moment cannot both take the last place. An unknown plan allows nothing. |

Every entry balances **per pool** as well as in total, so each pool has its own correct balance sheet. Moving value between pools needs explicit due-to and due-from lines.

Two SQLite behaviors shaped these triggers:

- `INSERT OR REPLACE` and `UPDATE OR REPLACE` remove rows without running delete triggers. Append-only tables therefore also block an insert over an existing key, and key changes.
- One `EXISTS` with several `OR` conditions read the whole ledger on every insert: 50,001 rows at 50,000 entries. Separate `EXISTS` checks each use an index.

The other append-only tables use the same pattern: no `UPDATE`, no `DELETE`, and no insert over an existing key.

**Limit of this protection:** someone with Cloudflare account access to D1 can drop a trigger, or replace a club fee or person that has no payments yet through the hidden `rowid`. The app never uses `OR REPLACE`. Restricting that access and exporting audit events outside the database are the controls for that case (see [SECURITY.md](SECURITY.md)).

## 4. Transactions and concurrency

D1 has no interactive transactions. Code cannot begin, read, decide and commit. What it has is `batch()`: a fixed list of statements that commits or rolls back as one unit.

So every financial command works like this:

1. Read what it needs and calculate in TypeScript.
2. Build one batch: guards, business rows, journal entry, audit event, outbox message.
3. Submit. Everything commits, or nothing does.

Data can change between steps 1 and 2, so each batch re-checks its assumptions with a **guard**: an insert that violates a `CHECK` when the assumption is false.

```sql
-- "The pool still holds enough cash"
INSERT INTO guard (ok)
SELECT COALESCE(SUM(l.debit - l.credit), 0) >= ?
FROM journal_lines l
JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
WHERE l.org_id = ? AND l.account_id = ? AND l.pool_id = ?;

-- "I am the one who moved this request out of pending"
UPDATE approval_requests SET status = 'approved' WHERE org_id = ? AND id = ? AND status = 'pending';
INSERT INTO guard (ok) SELECT changes();
```

Other guards needed, in the same form:

- **Unit price:** the pool's net assets still equal the figure used in the calculation.
- **Distribution limit:** distributable profit, recalculated from the ledger, still covers the declared amount.
- **Holdings:** no guard needed. A trigger rejects any movement that would go below zero.

Guard rows are deleted at the end of the same batch.

`idempotency_keys` (actor, key, request_hash, response_json) works the same way. The key is saved in the batch it belongs to, so a command sent twice acts once, and the repeat gets the first answer. Keys are deleted after 30 days.

Lists such as distribution lines are passed as one JSON parameter and expanded with `json_each`. This avoids the limit of 100 bound parameters per query.

## 5. What was tested

`design-checks/ledger.test.mjs` ran on 2026-12-23 against D1's local runtime (Miniflare), not a deployed database. All 82 checks passed. Removing any one of the 34 triggers makes the test fail, so each rule is really covered. The test also includes:

| Check | Result |
|---|---|
| A rejected batch leaves no partial rows | Pass |
| Another organization's account, a fractional amount, or a repeated idempotency key | Rejected |
| 10 simultaneous withdrawals of 30 from a balance of 100 | Exactly 3 succeed |
| 2 simultaneous transfers of a full holding | Exactly 1 succeeds |
| 2 simultaneous distribution submissions for one target | Exactly 1 succeeds |
| 3 simultaneous final approvals of one request | Exactly 1 succeeds |
| 500 lines inserted through one JSON parameter | Pass |
| Posting an entry with 5,000 already in the ledger | 17 rows read |

**Not tested yet:** the guards for the distribution limit and the pool's net assets. They need the full chart of accounts, so they belong to Phases 5 and 6.

## 6. D1 limits that affect the design

Checked against Cloudflare's documentation on 2026-12-23.

| Limit | Paid | Free | Effect |
|---|---|---|---|
| Database size | 10 GB | 500 MB | Files go to R2. Monitor size and plan the PostgreSQL move well before 10 GB. |
| Queries per Worker invocation | 1,000 | 50 | Batches use JSON inserts instead of one statement per row |
| Bound parameters per query | 100 | 100 | Same |
| Point-in-time recovery | 30 days | 7 days | Restores the **whole** database, so one organization cannot be restored alone |
| Query duration | 30 s | 30 s | Large reports run by period, in a queue |

## 7. Moving to PostgreSQL later

Only repositories contain SQL, and services submit work as one atomic batch, which maps onto a PostgreSQL transaction. The triggers, guards and `json_each` queries would need rewriting. Expect a real migration project, not a configuration change.
