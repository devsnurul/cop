import { formatTaka, formatUnits, type ExportName, type Permission } from "@cop/contracts";
import { today } from "../../platform/dates";
import { trialBalance } from "../accounting/service";
import type { Access } from "../authorization/access";
import { listCommitments, listContributions, listPayouts } from "../capital/reads";
import { listDistributions } from "../distributions/service";
import { listInvestments } from "../investments/service";
import { decide } from "../authorization/decide";

/** What someone needs to see the data, besides the permission to export. */
export const EXPORT_NEEDS: Record<ExportName, Permission> = {
  "trial-balance": "journal_entry.read", ledger: "journal_entry.read", contributions: "contribution.read", commitments: "contribution.read", payouts: "payment.read",
  distributions: "distribution.read", investments: "investment.read", ownership: "ownership.read", "audit-log": "audit_log.export",
};
const MAX_ROWS = 20_000;

/** A cell starting with one of these runs as a formula in a spreadsheet, so it is kept as text. Plain numbers stay numbers. */
const cell = (value: string | number | null) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?[\d.]+$/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
/** The mark at the start makes Excel read Bangla correctly. */
export const toCsv = (rows: (string | number | null)[][]) => `\uFEFF${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
const plain = (poisha: string) => formatTaka(poisha).replaceAll(",", "");

export async function exportRows(db: D1Database, access: Access, name: ExportName, range: { from: string; to: string }): Promise<(string | number | null)[][]> {
  const { orgId } = access;
  switch (name) {
    case "trial-balance": {
      const t = await trialBalance(db, orgId, range.to, undefined);
      return [["Code", "Account", "Type", "Debit", "Credit"], ...t.accounts.map((a) => [a.code, a.name, a.type, plain(a.debit), plain(a.credit)]), ["", "Total", "", plain(t.totalDebit), plain(t.totalCredit)]];
    }
    case "ledger": {
      const { results } = await db
        .prepare(
          `SELECT e.entry_no, e.entry_date, e.description, e.source_type, a.code, a.name, p.name AS pool, i.name AS investment, s.legal_name, CAST(l.debit AS TEXT) AS debit, CAST(l.credit AS TEXT) AS credit
           FROM journal_entries e JOIN journal_lines l ON l.org_id = e.org_id AND l.entry_id = e.id JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id
           LEFT JOIN pools p ON p.org_id = l.org_id AND p.id = l.pool_id LEFT JOIN investments i ON i.org_id = l.org_id AND i.id = l.investment_id LEFT JOIN shareholders s ON s.org_id = l.org_id AND s.id = l.shareholder_id
           WHERE e.org_id = ? AND e.status = 'posted' AND e.entry_date BETWEEN ? AND ? ORDER BY e.entry_no, l.line_no LIMIT ?`,
        )
        .bind(orgId, range.from, range.to, MAX_ROWS + 1)
        .all<Record<"entry_date" | "description" | "source_type" | "code" | "name" | "debit" | "credit", string> & { entry_no: number; pool: string | null; investment: string | null; legal_name: string | null }>();
      return [["Entry", "Date", "Description", "Source", "Code", "Account", "Fund", "Investment", "Shareholder", "Debit", "Credit"],
        ...results.map((r) => [r.entry_no, r.entry_date, r.description, r.source_type, r.code, r.name, r.pool, r.investment, r.legal_name, plain(r.debit), plain(r.credit)])];
    }
    case "contributions": {
      const list = (await listContributions(db, access, MAX_ROWS + 1)).filter((c) => c.receivedOn >= range.from && c.receivedOn <= range.to);
      return [["Received", "Fund", "Shareholder", "Amount", "Method", "Reference", "Units"], ...list.map((c) => [c.receivedOn, c.poolName, c.legalName, plain(c.amount), c.method, c.reference, c.units && formatUnits(c.units).replaceAll(",", "")])];
    }
    case "commitments":
      return [["Due", "Fund", "Shareholder", "Agreed", "Paid", "Outstanding", "Cancelled"], ...(await listCommitments(db, access)).map((c) => [c.dueDate, c.poolName, c.legalName, plain(c.amount), plain(c.paid), plain(c.outstanding), c.cancelled ? "yes" : "no"])];
    case "payouts":
      return [["Due", "Paid", "Kind", "Fund", "Shareholder", "Amount", "Reference"],
        ...(await listPayouts(db, access, MAX_ROWS + 1)).filter((p) => p.dueOn >= range.from && p.dueOn <= range.to).map((p) => [p.dueOn, p.paidOn, p.kind, p.poolName, p.legalName, plain(p.amount), p.reference])];
    case "distributions":
      return [["Record date", "Status", "For", "Shareholder", "Before tax", "Withheld", "Paid out"],
        ...(await listDistributions(db, access)).filter((d) => d.recordDate >= range.from && d.recordDate <= range.to).flatMap((d) => d.lines.map((l) => [d.recordDate, d.status, d.targetName, l.legalName, plain(l.gross), plain(l.withholding), plain(l.net)]))];
    case "investments":
      return [["Investment", "Fund", "Category", "Status", "Invested", "Cost now", "Value now", "Paper change", "Realized"],
        ...(await listInvestments(db, orgId)).filter((i) => decide(access, "investment.read", { poolId: i.poolId, investmentId: i.id, resourceId: i.id }).allowed)
          .map((i) => [i.name, i.poolName, i.category, i.status, plain(i.invested), plain(i.cost), plain(i.value), plain(i.paperChange), plain(i.realized)])];
    case "ownership": {
      const { results } = await db
        .prepare(
          `SELECT t.effective_date, c.name, s.id, s.legal_name, m.user_id, t.kind, CAST(t.delta_shares AS TEXT) AS shares FROM share_transactions t
           JOIN share_classes c ON c.org_id = t.org_id AND c.id = t.share_class_id JOIN shareholders s ON s.org_id = t.org_id AND s.id = t.shareholder_id LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id
           WHERE t.org_id = ? AND t.effective_date BETWEEN ? AND ? ORDER BY t.effective_date, t.created_at LIMIT ?`,
        )
        .bind(orgId, range.from, range.to, MAX_ROWS + 1)
        .all<{ effective_date: string; name: string; id: string; legal_name: string; user_id: string | null; kind: string; shares: string }>();
      return [["Date", "Share class", "Shareholder", "Change", "Shares"],
        ...results.filter((r) => decide(access, "ownership.read", { resourceId: r.id, ownerId: r.user_id }).allowed).map((r) => [r.effective_date, r.name, r.legal_name, r.kind, r.shares])];
    }
    case "audit-log": {
      const { results } = await db
        .prepare(
          `SELECT a.created_at, u.name, a.action, a.resource_type, a.resource_id, a.result, a.metadata_json FROM audit_events a LEFT JOIN users u ON u.id = a.actor_id
           WHERE a.org_id = ? AND a.created_at BETWEEN ? AND ? ORDER BY a.created_at LIMIT ?`,
        )
        .bind(orgId, Date.parse(range.from), Date.parse(range.to) + 86_399_999, MAX_ROWS + 1)
        .all<{ created_at: number; name: string | null; action: string; resource_type: string | null; resource_id: string | null; result: string; metadata_json: string }>();
      return [["Time (UTC)", "Person", "Action", "Record", "Record ID", "Result", "Details"], ...results.map((r) => [new Date(r.created_at).toISOString(), r.name, r.action, r.resource_type, r.resource_id, r.result, r.metadata_json])];
    }
  }
}
/** Refused, not cut short, so nobody mistakes part of a ledger for all of it. */
export const tooMany = (rows: unknown[]) => rows.length > MAX_ROWS + 1;
export const fileName = (name: ExportName, access: Access) => `${name}-${today(access.timezone)}.csv`;
