import { emailInsert } from "./email";
import { log } from "./log";

const HOUR = 60 * 60 * 1000;
/** What an account that follows other records should hold, compared with those records. */
const HELD = (event: string) => `
  SELECT m.org_id, COALESCE((SELECT SUM(l.credit - l.debit) FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
    WHERE l.org_id = m.org_id AND l.account_id = m.account_id), 0) AS held FROM account_mappings m WHERE m.event_key = '${event}'`;

const STANDS = "NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = c.org_id AND r.money_id = c.id)";

/** The database already refuses all of this. A result here means a rule was bypassed or removed. */
const CHECKS: Record<string, string> = {
  "An entry does not balance": `
    SELECT DISTINCT e.org_id FROM journal_entries e JOIN journal_lines l ON l.org_id = e.org_id AND l.entry_id = e.id
    WHERE e.status = 'posted' GROUP BY e.org_id, e.id, l.pool_id HAVING SUM(l.debit) <> SUM(l.credit)`,
  "Someone holds fewer than zero units": "SELECT DISTINCT org_id FROM (SELECT org_id FROM pool_unit_transactions GROUP BY org_id, pool_id, shareholder_id HAVING SUM(delta_units) < 0)",
  "Someone holds fewer than zero shares": "SELECT DISTINCT org_id FROM (SELECT org_id FROM share_transactions GROUP BY org_id, share_class_id, shareholder_id HAVING SUM(delta_shares) < 0)",
  "Money owed to shareholders differs from the ledger": `
    SELECT h.org_id FROM (${HELD("distributions_payable")}) h WHERE h.held <> (SELECT COALESCE(SUM(amount), 0) FROM payouts p WHERE p.org_id = h.org_id AND p.paid_on IS NULL)`,
  "Money waiting for units differs from the ledger": `
    SELECT h.org_id FROM (${HELD("awaiting_units")}) h WHERE h.held <> (
      SELECT COALESCE(SUM(c.amount), 0) FROM contributions c JOIN pools p ON p.org_id = c.org_id AND p.id = c.pool_id AND p.ownership_mode = 'dynamic'
      WHERE c.org_id = h.org_id AND NOT EXISTS (SELECT 1 FROM pool_unit_transactions u WHERE u.org_id = c.org_id AND u.source_id = c.id))`,
  "Membership fees differ from the ledger": `
    SELECT h.org_id FROM (${HELD("membership_fees")}) h WHERE h.held <> (
      SELECT COALESCE(SUM(c.amount), 0) FROM club_money c WHERE c.org_id = h.org_id AND c.kind = 'fees' AND ${STANDS})`,
  "A fee payment differs from the fees it paid": `
    SELECT DISTINCT c.org_id FROM club_money c WHERE c.kind = 'fees' AND ${STANDS}
      AND c.amount <> (SELECT COALESCE(SUM(d.amount), 0) FROM due_payments d WHERE d.org_id = c.org_id AND d.money_id = c.id)`,
  "Club money differs from its ledger entry": `
    SELECT DISTINCT c.org_id FROM club_money c WHERE NOT EXISTS (
      SELECT 1 FROM journal_entries e JOIN journal_lines l ON l.org_id = e.org_id AND l.entry_id = e.id AND l.account_id = c.account_id
      WHERE e.org_id = c.org_id AND e.idempotency_key = 'club_money:' || c.id AND e.status = 'posted' AND e.entry_date = c.date
        AND CASE c.kind WHEN 'spending' THEN l.debit ELSE l.credit END = c.amount)`,
  "A ledger entry has lost its club money record": `
    SELECT DISTINCT e.org_id FROM journal_entries e WHERE e.source_type = 'club_money' AND NOT EXISTS (SELECT 1 FROM club_money c WHERE c.org_id = e.org_id AND c.id = e.source_id)`,
  "A reversal of club money differs from its ledger entry": `
    SELECT DISTINCT r.org_id FROM club_money_reversals r WHERE NOT EXISTS (
      SELECT 1 FROM journal_entries e JOIN journal_entries o ON o.org_id = e.org_id AND o.id = e.reversal_of AND o.idempotency_key = 'club_money:' || r.money_id
      WHERE e.org_id = r.org_id AND e.idempotency_key = 'club_money_reversal:' || r.money_id AND e.status = 'posted' AND e.entry_date = r.date)`,
  "What is owed on a fee differs from its payments and waivers": `
    SELECT DISTINCT d.org_id FROM dues d WHERE d.owed <> d.amount - COALESCE((SELECT amount FROM due_waivers w WHERE w.org_id = d.org_id AND w.due_id = d.id), 0)
      - COALESCE((SELECT SUM(c.amount) FROM due_payments c WHERE c.org_id = d.org_id AND c.due_id = d.id
          AND NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = c.org_id AND r.money_id = c.money_id)), 0)`,
};
export type Problem = { problem: string; orgIds: string[] };

export async function findProblems(db: D1Database, now = Date.now()): Promise<Problem[]> {
  const names = Object.keys(CHECKS);
  const results = await db.batch<{ org_id: string }>(Object.values(CHECKS).map((sql) => db.prepare(sql)));
  const problems = names.map((problem, i) => ({ problem, orgIds: [...new Set((results[i]?.results ?? []).map((r) => r.org_id))] })).filter((p) => p.orgIds.length > 0);
  const stuck = await db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status <> 'done' AND created_at < ?").bind(now - 6 * HOUR).first<{ n: number }>();
  if (stuck && stuck.n > 0) problems.push({ problem: `${stuck.n} emails or notices are stuck for over six hours`, orgIds: [] });
  return problems;
}

/** Daily. The log line is what a Cloudflare alert watches, because email may be the part that is broken. */
export async function checkIntegrity(db: D1Database): Promise<void> {
  const problems = await findProblems(db);
  await db.prepare("INSERT INTO integrity_checks (checked_at, problems_json) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(Date.now(), JSON.stringify(problems)).run();
  if (problems.length === 0) return log("info", "integrity.ok");
  log("error", "integrity.failed", { problems: JSON.stringify(problems) });
  const { results } = await db.prepare("SELECT u.email FROM platform_admins a JOIN users u ON u.id = a.user_id AND u.status = 'active'").all<{ email: string }>();
  const text = `The daily check found:\n\n${problems.map((p) => `- ${p.problem}${p.orgIds.length > 0 ? ` (organization ${p.orgIds.join(", ")})` : ""}`).join("\n")}\n\nStop money movement in these organizations until this is explained. See "When something goes wrong" in SECURITY.md.`;
  if (results.length > 0) await db.batch(results.map((r) => emailInsert(db, { to: r.email, subject: "Joint Venture: the daily check found a problem", text })));
}
