import type { matchSchema, statementImportSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { sha256 } from "../../platform/crypto";
import { AppError } from "../../platform/errors";
import type { Access } from "../authorization/access";

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

/** The same statement imported twice adds nothing. Equal lines within one file are different payments, so they are numbered. */
export async function importStatement(db: D1Database, ctx: AuditContext, access: Access, { lines }: z.output<typeof statementImportSchema>) {
  const seen = new Map<string, number>();
  const rows = await Promise.all(
    lines.map((line) => {
      const text = JSON.stringify([line.postedOn, line.amount, line.description]);
      const n = (seen.get(line.accountId + text) ?? 0) + 1;
      seen.set(line.accountId + text, n);
      return sha256(`${text}${n}`).then((hash) => ({ ...line, amount: Number(line.amount), id: crypto.randomUUID(), hash }));
    }),
  );
  const assets = await db
    .prepare("SELECT COUNT(*) AS n FROM accounts WHERE org_id = ? AND type = 'asset' AND id IN (SELECT value FROM json_each(?))")
    .bind(access.orgId, JSON.stringify([...new Set(lines.map((l) => l.accountId))]))
    .first<{ n: number }>();
  if (assets?.n !== new Set(lines.map((l) => l.accountId)).size) throw notFound();
  const [added] = await db.batch([
    db
      .prepare(
        `INSERT INTO bank_statement_lines (org_id, id, account_id, posted_on, amount, description, import_hash)
         SELECT ?1, value ->> 'id', value ->> 'accountId', value ->> 'postedOn', value ->> 'amount', value ->> 'description', value ->> 'hash' FROM json_each(?2) WHERE true
         ON CONFLICT (org_id, account_id, import_hash) DO NOTHING`,
      )
      .bind(access.orgId, JSON.stringify(rows)),
    auditInsert(db, ctx, { action: "statement.imported", actorId: access.userId, orgId: access.orgId, metadata: { lines: lines.length } }),
  ]);
  return { added: added?.meta.changes ?? 0 };
}

export async function overview(db: D1Database, orgId: string, accountId: string) {
  const [statement, ledger, totals] = await db.batch([
    db
      .prepare(
        `SELECT s.id, s.account_id AS accountId, s.posted_on AS postedOn, CAST(s.amount AS TEXT) AS amount, s.description, e.entry_no AS entryNo
         FROM bank_statement_lines s LEFT JOIN reconciliations r ON r.org_id = s.org_id AND r.statement_line_id = s.id LEFT JOIN journal_entries e ON e.org_id = r.org_id AND e.id = r.entry_id
         WHERE s.org_id = ? AND s.account_id = ? ORDER BY r.entry_id IS NOT NULL, s.posted_on DESC LIMIT 300`,
      )
      .bind(orgId, accountId),
    db
      .prepare(
        `SELECT l.entry_id AS entryId, l.line_no AS lineNo, e.entry_no AS entryNo, e.entry_date AS date, e.description, CAST(l.debit - l.credit AS TEXT) AS amount
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
         WHERE l.org_id = ?1 AND l.account_id = ?2 AND NOT EXISTS (SELECT 1 FROM reconciliations r WHERE r.org_id = l.org_id AND r.entry_id = l.entry_id AND r.line_no = l.line_no)
         ORDER BY e.entry_date DESC, e.entry_no DESC LIMIT 300`,
      )
      .bind(orgId, accountId),
    db
      .prepare(
        `SELECT CAST((SELECT COALESCE(SUM(amount), 0) FROM bank_statement_lines WHERE org_id = ?1 AND account_id = ?2) AS TEXT) AS statementBalance,
                CAST(COALESCE(SUM(l.debit - l.credit), 0) AS TEXT) AS ledgerBalance
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted' WHERE l.org_id = ?1 AND l.account_id = ?2`,
      )
      .bind(orgId, accountId),
  ]);
  type Ledger = { entryId: string; lineNo: number; entryNo: number; date: string; description: string; amount: string };
  return {
    statement: statement?.results as { id: string; accountId: string; postedOn: string; amount: string; description: string; entryNo: number | null }[],
    ledger: ledger?.results as Ledger[],
    ...(totals?.results[0] as { statementBalance: string; ledgerBalance: string }),
  };
}

/** The database refuses lines with different amounts or accounts, and a line that is already matched. */
export async function match(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof matchSchema>) {
  await db.batch([
    db
      .prepare("INSERT INTO reconciliations (org_id, statement_line_id, entry_id, line_no, matched_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, input.statementLineId, input.entryId, input.lineNo, access.userId, Date.now()),
    auditInsert(db, ctx, { action: "statement.matched", actorId: access.userId, orgId: access.orgId, resourceType: "statement_line", resourceId: input.statementLineId, metadata: input }),
  ]);
}
export async function unmatch(db: D1Database, ctx: AuditContext, access: Access, statementLineId: string) {
  const removed = await db.prepare("DELETE FROM reconciliations WHERE org_id = ? AND statement_line_id = ?").bind(access.orgId, statementLineId).run();
  if (removed.meta.changes === 0) throw notFound();
  await auditInsert(db, ctx, { action: "statement.unmatched", actorId: access.userId, orgId: access.orgId, resourceType: "statement_line", resourceId: statementLineId }).run();
}
