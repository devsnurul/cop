import type {
  capitalCallSchema, capitalReturnSchema, contributionInputSchema, Operation, payoutInputSchema, unitChangeSchema, withdrawalInputSchema,
} from "@cop/contracts";
import type { z } from "zod";
import { AppError } from "../../platform/errors";
import { guard } from "../../platform/guard";
import { postEntry, type Line } from "../accounting/journal";
import type { ApprovedRequest, Definition } from "../approvals/operations";
import { mustHaveCash, readPool, redemption, unitsFor } from "./pool";
import { split } from "./split";

type In<T extends z.ZodType> = z.output<T>;
const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");

/** Large unit counts are sent as text, because a JavaScript number would round them. */
export const moveUnits = (
  db: D1Database, request: ApprovedRequest, m: { poolId: string; shareholderId: string; units: bigint; kind: "issue" | "redeem" | "transfer" | "adjust"; sourceId: string },
) =>
  db
    .prepare(
      `INSERT INTO pool_unit_transactions (org_id, id, pool_id, shareholder_id, delta_units, kind, effective_date, source_id, created_at)
       VALUES (?, ?, ?, ?, CAST(? AS INTEGER), ?, ?, ?, ?)`,
    )
    .bind(request.orgId, crypto.randomUUID(), m.poolId, m.shareholderId, m.units.toString(), m.kind, request.today, m.sourceId, Date.now());

export const addPayouts = (
  db: D1Database, request: ApprovedRequest, kind: "withdrawal" | "capital_return" | "distribution", poolId: string | null, dueOn: string, lines: { shareholderId: string; amount: bigint }[],
) =>
  db
    .prepare(
      `INSERT INTO payouts (org_id, id, kind, source_id, pool_id, shareholder_id, amount, due_on, created_at)
       SELECT ?1, value ->> 'id', ?2, ?3, ?4, value ->> 'shareholderId', value ->> 'amount', ?5, ?6 FROM json_each(?7)`,
    )
    .bind(request.orgId, kind, request.id, poolId, dueOn, Date.now(), JSON.stringify(lines.map((l) => ({ id: crypto.randomUUID(), shareholderId: l.shareholderId, amount: Number(l.amount) }))));

/** Posts an entry about the request itself. */
export const post = (db: D1Database, request: ApprovedRequest, entry: { date: string; description: string; sourceType: string; sourceId?: string }, lines: Line[]) =>
  postEntry(db, { orgId: request.orgId, id: crypto.randomUUID(), createdBy: request.createdBy, sourceId: request.id, ...entry }, lines);
const line = (event: Extract<Line["account"], { event: unknown }>["event"], side: "debit" | "credit", amount: bigint, about: Pick<Line, "poolId" | "investmentId" | "shareholderId">): Line[] =>
  amount === 0n ? [] : [{ account: { event }, ...about, ...(side === "debit" ? { debit: amount.toString() } : { credit: amount.toString() }) }];
export const debit = (event: Parameters<typeof line>[0], amount: bigint, about: Parameters<typeof line>[3]) => line(event, "debit", amount, about);
export const credit = (event: Parameters<typeof line>[0], amount: bigint, about: Parameters<typeof line>[3]) => line(event, "credit", amount, about);

export async function findCommitment(db: D1Database, orgId: string, id: string) {
  const row = await db
    .prepare(
      `SELECT c.pool_id, c.shareholder_id, c.cancelled_at, CAST(c.amount - COALESCE((SELECT SUM(amount) FROM contributions WHERE org_id = c.org_id AND commitment_id = c.id), 0) AS TEXT) AS outstanding
       FROM commitments c WHERE c.org_id = ? AND c.id = ?`,
    )
    .bind(orgId, id)
    .first<{ pool_id: string; shareholder_id: string; cancelled_at: number | null; outstanding: string }>();
  if (!row) throw notFound();
  return row;
}
export async function mustFitCommitment(db: D1Database, orgId: string, input: Pick<In<typeof contributionInputSchema>, "commitmentId" | "poolId" | "shareholderId" | "amount">) {
  if (!input.commitmentId) return;
  const c = await findCommitment(db, orgId, input.commitmentId);
  if (c.pool_id !== input.poolId || c.shareholder_id !== input.shareholderId || c.cancelled_at !== null) throw new AppError(422, "WRONG_COMMITMENT", "This commitment is for something else, or was cancelled.");
  if (BigInt(input.amount) > BigInt(c.outstanding)) throw new AppError(422, "TOO_MUCH", "This is more than what is still owed on the commitment.");
}

export async function findPayout(db: D1Database, orgId: string, id: string) {
  const row = await db
    .prepare("SELECT p.pool_id, p.shareholder_id, p.amount, p.paid_on, m.user_id FROM payouts p JOIN shareholders s ON s.org_id = p.org_id AND s.id = p.shareholder_id LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id WHERE p.org_id = ? AND p.id = ?")
    .bind(orgId, id)
    .first<{ pool_id: string | null; shareholder_id: string; amount: number; paid_on: string | null; user_id: string | null }>();
  if (!row) throw notFound();
  return row;
}
/** Contributions whose money arrived while units could not be issued. */
export async function findAwaiting(db: D1Database, orgId: string, id: string) {
  const row = await db
    .prepare(
      `SELECT c.pool_id, c.shareholder_id, c.amount FROM contributions c JOIN pools p ON p.org_id = c.org_id AND p.id = c.pool_id AND p.ownership_mode = 'dynamic'
       WHERE c.org_id = ? AND c.id = ? AND NOT EXISTS (SELECT 1 FROM pool_unit_transactions t WHERE t.org_id = c.org_id AND t.source_id = c.id)`,
    )
    .bind(orgId, id)
    .first<{ pool_id: string; shareholder_id: string; amount: number }>();
  if (!row) throw notFound();
  return row;
}

type Keys = Extract<Operation, "unit_change" | "capital_call" | "commitment_cancel" | "contribution" | "unit_issue" | "withdrawal" | "capital_return" | "payout">;
export const CAPITAL_OPERATIONS: Record<Keys, Definition> = {
  unit_change: {
    permission: "fund.approve",
    onApprove: async (db, request) => {
      const { poolId, kind, shareholderId, toShareholderId, units: text } = request.payload as In<typeof unitChangeSchema>;
      const units = BigInt(text);
      const state = await readPool(db, request.orgId, poolId, request.today);
      const move = (holder: string, delta: bigint) => moveUnits(db, request, { poolId, shareholderId: holder, units: delta, kind: kind === "cancel" ? "adjust" : kind, sourceId: request.id });
      if (kind === "issue") return [state.unchanged, move(shareholderId, units)];
      const held = state.units.get(shareholderId) ?? 0n;
      if (units > held) throw new AppError(409, "NOT_ENOUGH_UNITS", "The shareholder does not have that many units.");
      if (!toShareholderId) return [state.unchanged, move(shareholderId, -units)];
      // What was paid for the units goes with them, so a later withdrawal splits capital and gain correctly.
      const capital = (state.capitalOf(shareholderId) * units) / held;
      return [
        state.unchanged,
        move(shareholderId, -units),
        move(toShareholderId, units),
        ...(capital > 0n
          ? post(db, request, { date: request.today, description: "Units transferred", sourceType: "unit_transfer" }, [
              ...debit("shareholder_capital", capital, { poolId, shareholderId }), ...credit("shareholder_capital", capital, { poolId, shareholderId: toShareholderId }),
            ])
          : []),
      ];
    },
  },
  capital_call: {
    permission: "fund.approve",
    onApprove: (db, { orgId, id, payload }) => {
      const { poolId, dueDate, lines } = payload as In<typeof capitalCallSchema>;
      return [
        db
          .prepare(
            `INSERT INTO commitments (org_id, id, pool_id, shareholder_id, amount, due_date, approval_id, created_at)
             SELECT ?1, value ->> 'id', ?2, value ->> 'shareholderId', CAST(value ->> 'amount' AS INTEGER), ?3, ?4, ?5 FROM json_each(?6)`,
          )
          .bind(orgId, poolId, dueDate, id, Date.now(), JSON.stringify(lines.map((l) => ({ ...l, id: crypto.randomUUID() })))),
      ];
    },
  },
  commitment_cancel: {
    permission: "fund.approve",
    onApprove: (db, { orgId, payload }) => [
      db.prepare("UPDATE commitments SET cancelled_at = ? WHERE org_id = ? AND id = ?").bind(Date.now(), orgId, (payload as { commitmentId: string }).commitmentId),
    ],
  },
  contribution: {
    permission: "contribution.approve",
    onApprove: async (db, request) => {
      const input = request.payload as In<typeof contributionInputSchema>;
      const { poolId, shareholderId } = input;
      const amount = BigInt(input.amount);
      const id = crypto.randomUUID();
      const state = await readPool(db, request.orgId, poolId, request.today);
      await mustFitCommitment(db, request.orgId, input);
      const dynamic = state.pool.ownershipMode === "dynamic";
      const waits = dynamic && state.blocked !== null;
      return [
        state.unchanged,
        db
          .prepare(
            `INSERT INTO contributions (org_id, id, pool_id, shareholder_id, commitment_id, amount, received_on, method, reference, document_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(request.orgId, id, poolId, shareholderId, input.commitmentId, Number(amount), input.receivedOn, input.method, input.reference, input.documentId, Date.now()),
        ...post(db, request, { date: input.receivedOn, description: `Contribution, ${input.reference}`, sourceType: "contribution", sourceId: id }, [
          ...debit("bank", amount, { poolId }), ...credit(waits ? "awaiting_units" : "shareholder_capital", amount, { poolId, shareholderId }),
        ]),
        ...(dynamic && !waits ? [moveUnits(db, request, { poolId, shareholderId, units: unitsFor(state, amount), kind: "issue", sourceId: id })] : []),
      ];
    },
  },
  unit_issue: {
    permission: "contribution.approve",
    onApprove: async (db, request) => {
      const { contributionId } = request.payload as { contributionId: string };
      const { pool_id: poolId, shareholder_id: shareholderId, amount } = await findAwaiting(db, request.orgId, contributionId);
      const state = await readPool(db, request.orgId, poolId, request.today);
      if (state.blocked) throw new AppError(409, "BLOCKED", state.blocked);
      return [
        state.unchanged,
        ...post(db, request, { date: request.today, description: "Units issued for an earlier contribution", sourceType: "unit_issue", sourceId: contributionId }, [
          ...debit("awaiting_units", BigInt(amount), { poolId, shareholderId }), ...credit("shareholder_capital", BigInt(amount), { poolId, shareholderId }),
        ]),
        moveUnits(db, request, { poolId, shareholderId, units: unitsFor(state, BigInt(amount)), kind: "issue", sourceId: contributionId }),
      ];
    },
  },
  withdrawal: {
    permission: "withdrawal.approve",
    onApprove: async (db, request) => {
      const { poolId, shareholderId, units } = request.payload as In<typeof withdrawalInputSchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      if (state.blocked) throw new AppError(409, "BLOCKED", state.blocked);
      const { payment, capital, gain, shortfall } = redemption(state, shareholderId, BigInt(units));
      mustHaveCash(state, payment);
      return [
        state.unchanged,
        moveUnits(db, request, { poolId, shareholderId, units: -BigInt(units), kind: "redeem", sourceId: request.id }),
        ...post(db, request, { date: request.today, description: "Withdrawal", sourceType: "withdrawal" }, [
          ...debit("shareholder_capital", capital, { poolId, shareholderId }),
          ...debit("retained_earnings", gain, { poolId, shareholderId }),
          ...credit("distributions_payable", payment, { poolId, shareholderId }),
          ...credit("withdrawal_adjustment", shortfall, { poolId, shareholderId }),
        ]),
        addPayouts(db, request, "withdrawal", poolId, request.today, [{ shareholderId, amount: payment }]),
      ];
    },
  },
  capital_return: {
    permission: "fund.approve",
    onApprove: async (db, request) => {
      const { poolId, amount: text } = request.payload as In<typeof capitalReturnSchema>;
      const amount = BigInt(text);
      const state = await readPool(db, request.orgId, poolId, request.today);
      if (state.totalUnits === 0n) throw new AppError(409, "NO_HOLDERS", "Nobody holds units in this fund.");
      mustHaveCash(state, amount);
      const lines = [...split(amount, [...state.units].map(([id, quantity]) => ({ id, quantity })))].map(([shareholderId, share]) => ({ shareholderId, amount: share })).filter((l) => l.amount > 0n);
      // Anything above what a person paid in would be profit, and that needs a distribution.
      if (lines.some((l) => l.amount > state.capitalOf(l.shareholderId))) throw new AppError(409, "MORE_THAN_CAPITAL", "Someone would get back more than they paid in. Use a distribution for profit.");
      return [
        state.unchanged,
        ...post(db, request, { date: request.today, description: "Capital returned", sourceType: "capital_return" }, [
          ...lines.flatMap((l) => debit("shareholder_capital", l.amount, { poolId, shareholderId: l.shareholderId })),
          ...lines.flatMap((l) => credit("distributions_payable", l.amount, { poolId, shareholderId: l.shareholderId })),
        ]),
        addPayouts(db, request, "capital_return", poolId, request.today, lines),
      ];
    },
  },
  payout: {
    permission: "payment.verify",
    onApprove: async (db, request) => {
      const input = request.payload as In<typeof payoutInputSchema>;
      const { pool_id: poolId, shareholder_id: shareholderId, amount } = await findPayout(db, request.orgId, input.payoutId);
      const bank = await db
        .prepare(
          `SELECT CAST(COALESCE(SUM(l.debit - l.credit), 0) AS TEXT) AS cash, (SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?1) AS entry_no
           FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
           WHERE l.org_id = ?1 AND l.pool_id IS ?2 AND l.account_id = (SELECT account_id FROM account_mappings WHERE org_id = ?1 AND event_key = 'bank')`,
        )
        .bind(request.orgId, poolId)
        .first<{ cash: string; entry_no: number }>();
      if (!bank || BigInt(bank.cash) < BigInt(amount)) throw new AppError(409, "NOT_ENOUGH_CASH", "The bank account does not hold enough for this payment.");
      return [
        guard(db, "(SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?) = ?", request.orgId, bank.entry_no),
        db.prepare("UPDATE payouts SET paid_on = ?, method = ?, reference = ? WHERE org_id = ? AND id = ?").bind(input.paidOn, input.method, input.reference, request.orgId, input.payoutId),
        ...post(db, request, { date: input.paidOn, description: `Paid to shareholder, ${input.reference}`, sourceType: "payout", sourceId: input.payoutId }, [
          ...debit("distributions_payable", BigInt(amount), { poolId, shareholderId }), ...credit("bank", BigInt(amount), { poolId }),
        ]),
      ];
    },
  },
};
