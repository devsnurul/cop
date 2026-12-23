import type { EventKey } from "./chart";

export type Line = {
  /** An account ID, or the event whose account is used. */
  account: { id: string } | { event: EventKey };
  poolId?: string | null;
  investmentId?: string | null;
  shareholderId?: string | null;
} & ({ debit: string } | { credit: string });

export type NewEntry = {
  orgId: string; id: string; date: string; description: string; createdBy: string;
  sourceType: string; sourceId: string; reversalOf?: string;
};

const open = (db: D1Database, e: NewEntry) =>
  db
    .prepare(
      `INSERT INTO journal_entries (org_id, id, entry_no, period_id, entry_date, source_type, source_id, reversal_of, idempotency_key, description, created_by, created_at)
       SELECT ?1, ?2, (SELECT COALESCE(MAX(entry_no), 0) + 1 FROM journal_entries WHERE org_id = ?1),
              (SELECT id FROM financial_periods WHERE org_id = ?1 AND ?3 BETWEEN start_date AND end_date), ?3, ?4, ?5, ?6, ?4 || ':' || ?5, ?7, ?8, ?9`,
    )
    .bind(e.orgId, e.id, e.date, e.sourceType, e.sourceId, e.reversalOf ?? null, e.description, e.createdBy, Date.now());
const post = (db: D1Database, e: NewEntry) =>
  db.prepare("UPDATE journal_entries SET status = 'posted' WHERE org_id = ? AND id = ?").bind(e.orgId, e.id);

/**
 * The only way anything reaches the ledger. Put these statements in the same batch as the record they belong to.
 * Triggers refuse an entry that does not balance, or a date in a closed period. One source posts at most once.
 */
export function postEntry(db: D1Database, entry: NewEntry, lines: Line[]): D1PreparedStatement[] {
  // Amounts have at most 15 digits, so these numbers are exact.
  const rows = lines.map((line) => ({
    account: "id" in line.account ? line.account.id : null,
    event: "event" in line.account ? line.account.event : null,
    pool: line.poolId ?? null,
    investment: line.investmentId ?? null,
    shareholder: line.shareholderId ?? null,
    debit: "debit" in line ? Number(line.debit) : 0,
    credit: "credit" in line ? Number(line.credit) : 0,
  }));
  return [
    open(db, entry),
    db
      .prepare(
        `INSERT INTO journal_lines (org_id, entry_id, line_no, account_id, pool_id, investment_id, shareholder_id, debit, credit)
         SELECT ?1, ?2, key + 1,
                COALESCE(value ->> 'account', (SELECT account_id FROM account_mappings WHERE org_id = ?1 AND event_key = value ->> 'event')),
                value ->> 'pool', value ->> 'investment', value ->> 'shareholder', value ->> 'debit', value ->> 'credit'
         FROM json_each(?3)`,
      )
      .bind(entry.orgId, entry.id, JSON.stringify(rows)),
    post(db, entry),
  ];
}

/** Copies the original with debits and credits swapped. */
export const reverseEntry = (db: D1Database, entry: NewEntry & { reversalOf: string }): D1PreparedStatement[] => [
  open(db, entry),
  db
    .prepare(
      `INSERT INTO journal_lines (org_id, entry_id, line_no, account_id, pool_id, investment_id, shareholder_id, debit, credit)
       SELECT org_id, ?1, line_no, account_id, pool_id, investment_id, shareholder_id, credit, debit FROM journal_lines WHERE org_id = ?2 AND entry_id = ?3`,
    )
    .bind(entry.id, entry.orgId, entry.reversalOf),
  post(db, entry),
];
