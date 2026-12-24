import type { clubMoneyInputSchema, duePaymentSchema, Operation } from "@cop/contracts";
import type { z } from "zod";
import { AppError } from "../../platform/errors";
import { guard } from "../../platform/guard";
import { reverseEntry, type Line } from "../accounting/journal";
import type { ApprovedRequest, Definition } from "../approvals/operations";
import { post } from "../capital/operations";

export type MoneyRow = {
  id: string; kind: "fees" | "income" | "spending"; account: string; person_id: string | null; person: string | null; user_id: string | null; membership_id: string | null;
  amount: string; date: string; reference: string; description: string; reversed: number; entry_id: string;
};
export const mustStand = (money: MoneyRow) => {
  if (money.reversed) throw new AppError(409, "ALREADY_REVERSED", "This was already reversed.");
};
export async function findMoney(db: D1Database, orgId: string, id: string): Promise<MoneyRow> {
  const row = await db
    .prepare(
      `SELECT c.id, c.kind, a.name AS account, c.person_id, p.name AS person, p.membership_id, m.user_id, CAST(c.amount AS TEXT) AS amount, c.date, c.reference, c.description, e.id AS entry_id,
              EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = c.org_id AND r.money_id = c.id) AS reversed
       FROM club_money c JOIN accounts a ON a.org_id = c.org_id AND a.id = c.account_id JOIN journal_entries e ON e.org_id = c.org_id AND e.idempotency_key = 'club_money:' || c.id
       LEFT JOIN people p ON p.org_id = c.org_id AND p.id = c.person_id LEFT JOIN memberships m ON m.org_id = p.org_id AND m.id = p.membership_id
       WHERE c.org_id = ? AND c.id = ?`,
    )
    .bind(orgId, id)
    .first<MoneyRow>();
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  return row;
}

type DueRow = { id: string; person_id: string; person: string; user_id: string | null; membership_id: string | null; fee: string; period_start: string; outstanding: string; waived: number };
export async function findDues(db: D1Database, orgId: string, ids: string[]): Promise<DueRow[]> {
  const { results } = await db
    .prepare(
      `SELECT d.id, d.person_id, p.name AS person, p.membership_id, m.user_id, f.name AS fee, d.period_start, CAST(d.owed AS TEXT) AS outstanding,
              EXISTS (SELECT 1 FROM due_waivers w WHERE w.org_id = d.org_id AND w.due_id = d.id) AS waived
       FROM dues d JOIN people p ON p.org_id = d.org_id AND p.id = d.person_id JOIN fee_plans f ON f.org_id = d.org_id AND f.id = d.plan_id
       LEFT JOIN memberships m ON m.org_id = p.org_id AND m.id = p.membership_id
       WHERE d.org_id = ? AND d.id IN (SELECT value FROM json_each(?))`,
    )
    .bind(orgId, JSON.stringify(ids))
    .all<DueRow>();
  return results;
}

/** One record and its one ledger entry. The record has the ID of the request that approved it. */
function record(
  db: D1Database, request: ApprovedRequest,
  m: { kind: MoneyRow["kind"]; accountId: string | null; personId: string | null; eventId: string | null; amount: bigint; date: string; method: string; reference: string; description: string },
) {
  const amount = m.amount.toString();
  const account: Line["account"] = m.accountId ? { id: m.accountId } : { event: "membership_fees" };
  const held: Line["account"] = { event: m.method === "cash" ? "cash" : "bank" };
  const [debit, credit] = m.kind === "spending" ? [account, held] : [held, account];
  return [
    db
      .prepare(
        `INSERT INTO club_money (org_id, id, kind, account_id, person_id, event_id, amount, date, method, reference, description, created_at)
         VALUES (?1, ?2, ?3, COALESCE(?4, (SELECT account_id FROM account_mappings WHERE org_id = ?1 AND event_key = 'membership_fees')), ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
      )
      .bind(request.orgId, request.id, m.kind, m.accountId, m.personId, m.eventId, Number(m.amount), m.date, m.method, m.reference, m.description, Date.now()),
    ...post(db, request, { date: m.date, description: `${m.description}, ${m.reference}`, sourceType: "club_money" }, [{ account: debit, debit: amount }, { account: credit, credit: amount }]),
  ];
}

type Keys = Extract<Operation, "due_payment" | "due_waiver" | "club_money" | "club_money_reversal">;
export const CLUB_OPERATIONS: Record<Keys, Definition> = {
  due_payment: {
    permission: "club_money.approve",
    // Reads nothing: triggers refuse more than is still owed, and a reference that was used.
    onApprove: (db, request) => {
      const input = request.payload as z.output<typeof duePaymentSchema>;
      return [
        ...record(db, request, {
          kind: "fees", accountId: null, personId: input.personId, eventId: null, amount: input.lines.reduce((sum, l) => sum + BigInt(l.amount), 0n),
          date: input.receivedOn, method: input.method, reference: input.reference, description: "Membership fees",
        }),
        db
          .prepare("INSERT INTO due_payments (org_id, money_id, due_id, amount) SELECT ?, ?, value ->> 'dueId', CAST(value ->> 'amount' AS INTEGER) FROM json_each(?)")
          .bind(request.orgId, request.id, JSON.stringify(input.lines)),
      ];
    },
  },
  due_waiver: {
    permission: "club_money.approve",
    onApprove: async (db, { orgId, id, payload }) => {
      const { dueId, outstanding, reason } = payload as { dueId: string; outstanding: string; reason: string };
      const [due] = await findDues(db, orgId, [dueId]);
      if (due?.waived) throw new AppError(409, "ALREADY_WAIVED", "This fee was already waived.");
      // The approver agreed to waive the amount in the request, not another one.
      if (due?.outstanding !== outstanding) throw new AppError(409, "FEE_CHANGED", "What is owed on this fee changed after the request. Reject it and ask again.");
      return [
        guard(db, "(SELECT owed FROM dues WHERE org_id = ? AND id = ?) = CAST(? AS INTEGER)", orgId, dueId, outstanding),
        db.prepare("INSERT INTO due_waivers (org_id, due_id, amount, request_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(orgId, dueId, Number(outstanding), id, reason, Date.now()),
      ];
    },
  },
  club_money: {
    permission: "club_money.approve",
    onApprove: (db, request) => {
      const input = request.payload as z.output<typeof clubMoneyInputSchema>;
      return record(db, request, { ...input, personId: null, amount: BigInt(input.amount) });
    },
  },
  club_money_reversal: {
    permission: "club_money.approve",
    onApprove: async (db, { orgId, id, payload, createdBy }) => {
      const { moneyId, date, reason } = payload as { moneyId: string; date: string; reason: string };
      const money = await findMoney(db, orgId, moneyId);
      mustStand(money);
      return [
        // A trigger allows this once per record, so a reversal approved meanwhile stops the batch.
        db.prepare("INSERT INTO club_money_reversals (org_id, money_id, request_id, date, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(orgId, moneyId, id, date, reason, Date.now()),
        ...reverseEntry(db, {
          orgId, id: crypto.randomUUID(), date, description: `Reversal of ${money.description}, ${money.reference}: ${reason}`, createdBy,
          sourceType: "club_money_reversal", sourceId: moneyId, reversalOf: money.entry_id,
        }),
      ];
    },
  },
};
