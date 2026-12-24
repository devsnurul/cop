import type { Account, accountInputSchema, Entry, entryInputSchema, Period } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { ApprovedRequest } from "../approvals/operations";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { CONTROL_KEYS, DEFAULT_CHART } from "./chart";
import { postEntry, reverseEntry } from "./journal";
import { OPENING, undoOpening } from "./opening";

type EntryInput = z.output<typeof entryInputSchema>;
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const PAGE = 50;

/** Creates the accounts and the first period. */
export async function setUp(db: D1Database, ctx: AuditContext, access: Access, period: { startDate: string; endDate: string }) {
  const { orgId } = access;
  const chart = DEFAULT_CHART.map((a) => ({ ...a, id: crypto.randomUUID() }));
  const saved = await runGuarded(db, [
    guard(db, "NOT EXISTS (SELECT 1 FROM accounts WHERE org_id = ?)", orgId),
    db
      .prepare("INSERT INTO accounts (org_id, id, code, name, type) SELECT ?, value ->> 'id', value ->> 'code', value ->> 'name', value ->> 'type' FROM json_each(?)")
      .bind(orgId, JSON.stringify(chart)),
    db
      .prepare("INSERT INTO account_mappings (org_id, event_key, account_id) SELECT ?, value ->> 'event', value ->> 'id' FROM json_each(?) WHERE value ->> 'event' IS NOT NULL")
      .bind(orgId, JSON.stringify(chart)),
    ...periodInsert(db, ctx, access, period),
    auditInsert(db, ctx, { action: "accounting.set_up", actorId: access.userId, orgId }),
  ]);
  if (!saved) throw new AppError(409, "ALREADY_SET_UP", "Accounting is already set up.");
}

export async function listAccounts(db: D1Database, orgId: string): Promise<Account[]> {
  const { results } = await db
    .prepare(
      `SELECT a.id, a.code, a.name, a.type, EXISTS (SELECT 1 FROM account_mappings m WHERE m.org_id = a.org_id AND m.account_id = a.id
         AND m.event_key IN (SELECT value FROM json_each(?))) AS control
       FROM accounts a WHERE a.org_id = ? ORDER BY a.code`,
    )
    .bind(JSON.stringify(CONTROL_KEYS), orgId)
    .all<Omit<Account, "control"> & { control: number }>();
  return results.map((a) => ({ ...a, control: a.control === 1 }));
}

export async function addAccount(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof accountInputSchema>) {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO accounts (org_id, id, code, name, type) VALUES (?, ?, ?, ?, ?)").bind(access.orgId, id, input.code, input.name, input.type),
    auditInsert(db, ctx, { action: "account.created", actorId: access.userId, orgId: access.orgId, resourceType: "account", resourceId: id, metadata: input }),
  ]);
  return { id };
}

// Periods

export async function listPeriods(db: D1Database, orgId: string): Promise<Period[]> {
  const { results } = await db
    .prepare("SELECT id, start_date AS startDate, end_date AS endDate, status FROM financial_periods WHERE org_id = ? ORDER BY start_date DESC")
    .bind(orgId)
    .all<Period>();
  return results;
}

function periodInsert(db: D1Database, ctx: AuditContext, access: Access, period: { startDate: string; endDate: string }) {
  const id = crypto.randomUUID();
  return [
    db.prepare("INSERT INTO financial_periods (org_id, id, start_date, end_date) VALUES (?, ?, ?, ?)").bind(access.orgId, id, period.startDate, period.endDate),
    auditInsert(db, ctx, { action: "period.opened", actorId: access.userId, orgId: access.orgId, resourceType: "period", resourceId: id, metadata: period }),
  ];
}
export const addPeriod = (db: D1Database, ctx: AuditContext, access: Access, period: { startDate: string; endDate: string }) =>
  db.batch(periodInsert(db, ctx, access, period));

async function findPeriod(db: D1Database, orgId: string, id: string) {
  const period = (await listPeriods(db, orgId)).find((p) => p.id === id);
  if (!period) throw notFound();
  return period;
}

export async function closePeriod(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const period = await findPeriod(db, access.orgId, id);
  const saved = await runGuarded(db, [
    guard(
      db,
      `EXISTS (SELECT 1 FROM financial_periods WHERE org_id = ?1 AND id = ?2 AND status = 'open')
       AND NOT EXISTS (SELECT 1 FROM financial_periods WHERE org_id = ?1 AND status = 'open' AND end_date < ?3)`,
      access.orgId, id, period.startDate,
    ),
    db.prepare("UPDATE financial_periods SET status = 'closed' WHERE org_id = ? AND id = ?").bind(access.orgId, id),
    auditInsert(db, ctx, { action: "period.closed", actorId: access.userId, orgId: access.orgId, resourceType: "period", resourceId: id }),
  ]);
  if (!saved) throw new AppError(409, "CANNOT_CLOSE", "This period is already closed, or an earlier one is still open.");
}

export async function askReopen(db: D1Database, ctx: AuditContext, access: Access, id: string, reason: string) {
  const { startDate, endDate, status } = await findPeriod(db, access.orgId, id);
  if (status === "open") throw new AppError(409, "ALREADY_OPEN", "This period is open.");
  return prepareRequest(db, ctx, {
    orgId: access.orgId, operation: "period_reopen", payload: { periodId: id, startDate, endDate, reason }, createdBy: access.userId,
  });
}
export const reopenPeriod = (db: D1Database, { orgId, id, payload }: ApprovedRequest) => [
  db
    .prepare("UPDATE financial_periods SET status = 'open', reopen_approval_id = ? WHERE org_id = ? AND id = ?")
    .bind(id, orgId, (payload as { periodId: string }).periodId),
];

// Entries made by hand. Business records post their own.

/** Early answers for the person asking. The triggers check again when the entry is posted. */
export async function mustBeOpen(db: D1Database, orgId: string, date: string) {
  const period = (await listPeriods(db, orgId)).find((p) => p.startDate <= date && date <= p.endDate);
  if (!period) throw new AppError(409, "NO_PERIOD", "No accounting period covers this date.");
  if (period.status === "closed") throw new AppError(409, "PERIOD_CLOSED", "This date is in a closed period.");
}

/**
 * An entry has no reference, so its date, description and total stand for it. This makes it safe to upload a file again.
 * shortcut: two equal requests sent at the same moment both wait, and the approver sees both. Add a unique index if that happens.
 */
async function mustBeNew(db: D1Database, orgId: string, { date, description }: EntryInput, amount: bigint) {
  const same = await db
    .prepare(
      `SELECT r.status FROM approval_requests r
       WHERE r.org_id = ? AND r.operation = 'journal_entry' AND r.status IN ('pending', 'approved') AND r.amount = ?
         AND r.payload_json ->> 'date' = ? AND lower(r.payload_json ->> 'description') = lower(?)
         AND NOT EXISTS (SELECT 1 FROM journal_entries e JOIN journal_entries x ON x.org_id = e.org_id AND x.reversal_of = e.id
                         WHERE e.org_id = r.org_id AND e.source_type = 'manual' AND e.source_id = r.id)`,
    )
    .bind(orgId, Number(amount), date, description)
    .first<{ status: string }>();
  if (!same) return;
  const other = "If this is another one, change its description.";
  throw same.status === "pending"
    ? new AppError(409, "ALREADY_WAITING", `An entry with this date, description and total already waits for approval. ${other}`)
    : new AppError(409, "ALREADY_RECORDED", `An entry with this date, description and total is already posted. ${other}`);
}

export async function askEntry(db: D1Database, ctx: AuditContext, access: Access, input: EntryInput) {
  await mustBeOpen(db, access.orgId, input.date);
  const accounts = new Map((await listAccounts(db, access.orgId)).map((a) => [a.id, a]));
  const lines = input.lines.map((line) => {
    const account = accounts.get(line.accountId);
    if (!account) throw new AppError(422, "UNKNOWN_ACCOUNT", "One of these accounts does not exist.");
    if (account.control) {
      throw new AppError(422, "CONTROL_ACCOUNT", `"${account.name}" follows contributions, fees, investments and similar records. It can't be changed by hand.`);
    }
    return { ...line, account: `${account.code} ${account.name}` };
  });
  const poolIds = [...new Set(lines.flatMap((l) => (l.poolId ? [l.poolId] : [])))];
  const pools = await db
    .prepare("SELECT COUNT(*) AS n FROM pools WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))")
    .bind(access.orgId, JSON.stringify(poolIds))
    .first<{ n: number }>();
  if (pools?.n !== poolIds.length) throw new AppError(422, "UNKNOWN_POOL", "One of these funds does not exist.");
  const amount = lines.reduce((sum, l) => sum + BigInt(l.debit ?? "0"), 0n);
  await mustBeNew(db, access.orgId, input, amount);
  return prepareRequest(db, ctx, { orgId: access.orgId, operation: "journal_entry", payload: { ...input, lines }, createdBy: access.userId, amount });
}
export function postManualEntry(db: D1Database, { orgId, id, payload, createdBy }: ApprovedRequest) {
  const { date, description, lines } = payload as EntryInput;
  return postEntry(
    db,
    { orgId, id: crypto.randomUUID(), date, description, createdBy, sourceType: "manual", sourceId: id },
    lines.map((l) => ({ account: { id: l.accountId }, poolId: l.poolId, ...(l.debit ? { debit: l.debit } : { credit: l.credit ?? "0" }) })),
  );
}

export async function askReversal(db: D1Database, ctx: AuditContext, access: Access, id: string, input: { date: string; reason: string }) {
  const entry = await db
    .prepare(
      `SELECT e.entry_no, e.entry_date, e.description, e.source_type, e.source_id, (SELECT CAST(SUM(debit) AS TEXT) FROM journal_lines WHERE org_id = e.org_id AND entry_id = e.id) AS amount,
              EXISTS (SELECT 1 FROM journal_entries r WHERE r.org_id = e.org_id AND r.reversal_of = e.id) AS reversed
       FROM journal_entries e WHERE e.org_id = ? AND e.id = ? AND e.status = 'posted'`,
    )
    .bind(access.orgId, id)
    .first<{ entry_no: number; entry_date: string; description: string; source_type: string; source_id: string; amount: string; reversed: number }>();
  if (!entry) throw notFound();
  if (entry.source_type !== "manual" && entry.source_type !== OPENING) throw new AppError(409, "NOT_MANUAL", "This entry belongs to another record. Correct that record instead.");
  if (entry.reversed) throw new AppError(409, "ALREADY_REVERSED", "This entry was already reversed.");
  if (input.date < entry.entry_date) throw new AppError(422, "TOO_EARLY", "The reversal can't be dated before the entry.");
  await mustBeOpen(db, access.orgId, input.date);
  // Asked now for the early answer. The approval asks again.
  if (entry.source_type === OPENING) await undoOpening(db, access.orgId, { id, sourceId: entry.source_id }, { id: "", date: input.date });
  return prepareRequest(db, ctx, {
    orgId: access.orgId, operation: "journal_reversal", createdBy: access.userId, amount: BigInt(entry.amount),
    payload: { entryId: id, entryNo: entry.entry_no, description: entry.description, ...input },
  });
}
export async function postReversal(db: D1Database, { orgId, id, payload, createdBy }: ApprovedRequest) {
  const { entryId, entryNo, date, reason } = payload as { entryId: string; entryNo: number; date: string; reason: string };
  const entry = await db.prepare("SELECT source_type, source_id FROM journal_entries WHERE org_id = ? AND id = ?").bind(orgId, entryId).first<{ source_type: string; source_id: string }>();
  const undone = entry?.source_type === OPENING ? await undoOpening(db, orgId, { id: entryId, sourceId: entry.source_id }, { id, date }) : [];
  return [...undone, ...reverseEntry(db, {
    orgId, id: crypto.randomUUID(), date, description: `Reversal of entry ${entryNo}: ${reason}`, createdBy, sourceType: "reversal", sourceId: id, reversalOf: entryId,
  })];
}

// Reading

/** Newest first. Pass the last number seen to get the next page. */
export async function listEntries(db: D1Database, orgId: string, filter: { before?: number | undefined; accountId?: string | undefined }): Promise<Entry[]> {
  const { results } = await db
    .prepare(
      `SELECT e.id, e.entry_no AS entryNo, e.entry_date AS date, e.description, e.source_type AS sourceType, e.reversal_of AS reversalOf,
              EXISTS (SELECT 1 FROM journal_entries r WHERE r.org_id = e.org_id AND r.reversal_of = e.id) AS reversed,
              (SELECT json_group_array(json_object('accountCode', a.code, 'accountName', a.name, 'poolId', l.pool_id, 'debit', CAST(l.debit AS TEXT), 'credit', CAST(l.credit AS TEXT)) ORDER BY l.line_no)
               FROM journal_lines l JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id WHERE l.org_id = e.org_id AND l.entry_id = e.id) AS lines
       FROM journal_entries e WHERE e.org_id = ?1 AND e.status = 'posted' AND (?2 IS NULL OR e.entry_no < ?2)
         AND (?3 IS NULL OR e.id IN (SELECT entry_id FROM journal_lines WHERE org_id = ?1 AND account_id = ?3))
       ORDER BY e.entry_no DESC LIMIT ${PAGE}`,
    )
    .bind(orgId, filter.before ?? null, filter.accountId ?? null)
    .all<Omit<Entry, "reversed" | "lines"> & { reversed: number; lines: string }>();
  return results.map((e) => ({ ...e, reversed: e.reversed === 1, lines: JSON.parse(e.lines) as Entry["lines"] }));
}

export async function trialBalance(db: D1Database, orgId: string, date: string, poolId: string | undefined) {
  const [accounts, { results }] = await Promise.all([
    listAccounts(db, orgId),
    db
      .prepare(
        `SELECT l.account_id AS id, CAST(SUM(l.debit) AS TEXT) AS debit, CAST(SUM(l.credit) AS TEXT) AS credit
         FROM journal_entries e JOIN journal_lines l ON l.org_id = e.org_id AND l.entry_id = e.id
         WHERE e.org_id = ?1 AND e.status = 'posted' AND e.entry_date <= ?2 AND (?3 IS NULL OR l.pool_id = ?3) GROUP BY l.account_id`,
      )
      .bind(orgId, date, poolId ?? null)
      .all<{ id: string; debit: string; credit: string }>(),
  ]);
  const sums = new Map(results.map((r) => [r.id, BigInt(r.debit) - BigInt(r.credit)]));
  const rows = accounts.map((account) => {
    const net = sums.get(account.id) ?? 0n;
    return { ...account, debit: (net > 0n ? net : 0n).toString(), credit: (net < 0n ? -net : 0n).toString() };
  });
  const total = (side: "debit" | "credit") => rows.reduce((sum, r) => sum + BigInt(r[side]), 0n).toString();
  return { date, accounts: rows, totalDebit: total("debit"), totalCredit: total("credit") };
}
