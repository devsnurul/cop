import type { distributionInputSchema } from "@cop/contracts";
import type { z } from "zod";
import type { AuditContext } from "../../platform/audit";
import { today } from "../../platform/dates";
import { AppError } from "../../platform/errors";
import { guard } from "../../platform/guard";
import type { Definition } from "../approvals/operations";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { addPayouts, credit, debit, post } from "../capital/operations";
import { readPool } from "../capital/pool";
import { split } from "../capital/split";

type Input = z.output<typeof distributionInputSchema>;
type Target = Pick<Input, "targetType" | "targetId">;
const max0 = (value: bigint) => (value > 0n ? value : 0n);

/** The profit that may be shared now, the free cash, who holds what, and a guard for all of it. */
export async function limits(db: D1Database, orgId: string, target: Target, day: string) {
  if (target.targetType === "pool") {
    const state = await readPool(db, orgId, target.targetId, day);
    return { name: state.pool.name, poolId: state.pool.id, distributable: state.distributable, freeCash: state.freeCash, holders: state.units, unchanged: state.unchanged };
  }
  // Shares are in the organization itself, so this uses only what does not belong to a fund.
  const [classes, sums, held] = await db.batch([
    db.prepare("SELECT name FROM share_classes WHERE org_id = ? AND id = ?").bind(orgId, target.targetId),
    db
      .prepare(
        `SELECT (SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?1) AS entry_no,
                CAST(COALESCE(SUM(CASE WHEN a.type IN ('income', 'expense') OR m.event_key = 'retained_earnings' THEN l.credit - l.debit END), 0) AS TEXT) AS profit,
                CAST(COALESCE(SUM(CASE WHEN m.event_key IN ('bank', 'distributions_payable', 'withholding_payable') THEN l.debit - l.credit END), 0) AS TEXT) AS cash
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
         JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id LEFT JOIN account_mappings m ON m.org_id = a.org_id AND m.account_id = a.id
         WHERE l.org_id = ?1 AND l.pool_id IS NULL`,
      )
      .bind(orgId),
    db
      .prepare(
        `SELECT shareholder_id, CAST(SUM(delta_shares) AS TEXT) AS quantity FROM share_transactions
         WHERE org_id = ? AND share_class_id = ? GROUP BY shareholder_id HAVING SUM(delta_shares) > 0 ORDER BY shareholder_id`,
      )
      .bind(orgId, target.targetId),
  ]);
  const name = (classes?.results[0] as { name: string } | undefined)?.name;
  const totals = sums?.results[0] as { entry_no: number; profit: string; cash: string } | undefined;
  if (!name || !totals) throw new AppError(404, "NOT_FOUND", "Not found.");
  return {
    name, poolId: null, distributable: max0(BigInt(totals.profit)), freeCash: BigInt(totals.cash),
    holders: new Map((held?.results as { shareholder_id: string; quantity: string }[]).map((h) => [h.shareholder_id, BigInt(h.quantity)])),
    unchanged: guard(db, "(SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?) = ?", orgId, totals.entry_no),
  };
}
const mustCover = (l: Awaited<ReturnType<typeof limits>>, declared: bigint) => {
  if (declared > l.distributable) throw new AppError(409, "MORE_THAN_PROFIT", "This is more than the profit that can be shared. Paper gains and capital are not included.");
  if (declared > l.freeCash) throw new AppError(409, "NOT_ENOUGH_CASH", "There is not enough free cash for this.");
};

/** Half up, in whole poisha. */
const withheld = (gross: bigint, bp: number) => (gross * BigInt(bp) + 5_000n) / 10_000n;

export async function askDistribution(db: D1Database, ctx: AuditContext, access: Access, input: Input) {
  const { orgId, userId } = access;
  const recordDate = today(access.timezone);
  if (input.payOn < recordDate) throw new AppError(422, "TOO_EARLY", "The payment date can't be in the past.");
  const current = await limits(db, orgId, input, recordDate);
  mustCover(current, BigInt(input.declared));
  if (current.holders.size === 0) throw new AppError(409, "NO_HOLDERS", "Nobody holds anything here yet.");
  const manual = input.manualLines && new Map(input.manualLines.map((l) => [l.shareholderId, BigInt(l.amount)]));
  if (manual && [...manual.keys()].some((id) => !current.holders.has(id))) throw new AppError(422, "NOT_A_HOLDER", "Everyone listed must hold units or shares.");
  const shares = manual ?? split(BigInt(input.declared), [...current.holders].map(([id, quantity]) => ({ id, quantity })));
  const lines = [...shares].filter(([, gross]) => gross > 0n).map(([shareholderId, gross]) => ({
    shareholderId, quantity: (current.holders.get(shareholderId) ?? 0n).toString(), gross: Number(gross), withholding: Number(withheld(gross, input.withholdingBp)),
  }));
  const id = crypto.randomUUID();
  const { manualLines: _manual, ...terms } = input;
  void _manual;
  const request = await prepareRequest(db, ctx, {
    orgId, operation: "distribution", createdBy: userId, amount: BigInt(input.declared),
    payload: { ...terms, distributionId: id, poolId: current.poolId, targetName: current.name, recordDate, people: lines.length, manual: manual !== null },
    // Everyone gets the same rule applied, so holders may still decide. A split by hand favours someone, so they may not.
    subjectIds: manual ? await usersOf(db, orgId, lines.map((l) => l.shareholderId)) : [],
  });
  return {
    result: { id: request.id },
    statements: [
      current.unchanged,
      db
        .prepare("INSERT INTO distributions (org_id, id, target_type, target_id, record_date, declared, pay_on, withholding_bp) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(orgId, id, input.targetType, input.targetId, recordDate, Number(input.declared), input.payOn, input.withholdingBp),
      db
        .prepare(
          `INSERT INTO distribution_lines (org_id, distribution_id, shareholder_id, quantity, gross, withholding)
           SELECT ?1, ?2, value ->> 'shareholderId', CAST(value ->> 'quantity' AS INTEGER), value ->> 'gross', value ->> 'withholding' FROM json_each(?3)`,
        )
        .bind(orgId, id, JSON.stringify(lines)),
      setStatus(db, orgId, id, "pending"),
      ...request.statements,
    ],
  };
}
async function usersOf(db: D1Database, orgId: string, shareholderIds: string[]): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT DISTINCT m.user_id FROM shareholders s JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id WHERE s.org_id = ? AND s.id IN (SELECT value FROM json_each(?))")
    .bind(orgId, JSON.stringify(shareholderIds))
    .all<{ user_id: string }>();
  return results.map((r) => r.user_id);
}
const setStatus = (db: D1Database, orgId: string, id: string, status: "pending" | "approved" | "rejected") =>
  db.prepare("UPDATE distributions SET status = ? WHERE org_id = ? AND id = ?").bind(status, orgId, id);

type Payload = Target & { distributionId: string; declared: string; payOn: string };
export const DISTRIBUTION_OPERATION: Definition = {
  permission: "distribution.approve",
  onApprove: async (db, request) => {
    const { distributionId, declared, payOn, ...target } = request.payload as Payload;
    const current = await limits(db, request.orgId, target, request.today);
    mustCover(current, BigInt(declared));
    const { results: lines } = await db
      .prepare("SELECT shareholder_id, gross, withholding FROM distribution_lines WHERE org_id = ? AND distribution_id = ? ORDER BY shareholder_id")
      .bind(request.orgId, distributionId)
      .all<{ shareholder_id: string; gross: number; withholding: number }>();
    const { poolId } = current;
    const each = lines.map((l) => ({ shareholderId: l.shareholder_id, gross: BigInt(l.gross), withholding: BigInt(l.withholding) }));
    return [
      current.unchanged,
      setStatus(db, request.orgId, distributionId, "approved"),
      ...post(db, request, { date: request.today, description: "Profit distribution", sourceType: "distribution", sourceId: distributionId }, [
        ...debit("retained_earnings", BigInt(declared), { poolId }),
        ...each.flatMap((l) => [
          ...credit("distributions_payable", l.gross - l.withholding, { poolId, shareholderId: l.shareholderId }),
          ...credit("withholding_payable", l.withholding, { poolId, shareholderId: l.shareholderId }),
        ]),
      ]),
      addPayouts(db, request, "distribution", poolId, payOn > request.today ? payOn : request.today, each.map((l) => ({ shareholderId: l.shareholderId, amount: l.gross - l.withholding })).filter((l) => l.amount > 0n)),
    ];
  },
  onReject: (db, { orgId, payload }) => [setStatus(db, orgId, (payload as Payload).distributionId, "rejected")],
};

export async function listLimits(db: D1Database, access: Access) {
  const { results } = await db
    .prepare("SELECT 'pool' AS targetType, id AS targetId FROM pools WHERE org_id = ?1 UNION ALL SELECT 'share_class', id FROM share_classes WHERE org_id = ?1")
    .bind(access.orgId)
    .all<Target>();
  return Promise.all(
    results.map(async (t) => {
      const { name, distributable } = await limits(db, access.orgId, t, today(access.timezone));
      return { ...t, name, distributable: distributable.toString() };
    }),
  );
}

type LineRow = { distribution_id: string; shareholder_id: string; legal_name: string; user_id: string | null; quantity: string; gross: number; withholding: number };
/** A shareholder sees each distribution they are in, with their own line only. */
export async function listDistributions(db: D1Database, access: Access) {
  const [heads, lines] = await db.batch([
    db
      .prepare(
        `SELECT d.id, COALESCE(p.name, c.name) AS targetName, CAST(d.declared AS TEXT) AS declared, d.record_date AS recordDate, d.pay_on AS payOn, d.status, CASE d.target_type WHEN 'pool' THEN d.target_id END AS pool_id
         FROM distributions d LEFT JOIN pools p ON p.org_id = d.org_id AND p.id = d.target_id LEFT JOIN share_classes c ON c.org_id = d.org_id AND c.id = d.target_id
         WHERE d.org_id = ? ORDER BY d.record_date DESC, d.rowid DESC LIMIT 100`,
      )
      .bind(access.orgId),
    db
      .prepare(
        `SELECT l.distribution_id, l.shareholder_id, s.legal_name, m.user_id, CAST(l.quantity AS TEXT) AS quantity, l.gross, l.withholding
         FROM distribution_lines l JOIN shareholders s ON s.org_id = l.org_id AND s.id = l.shareholder_id LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id
         WHERE l.org_id = ?1 AND l.distribution_id IN (SELECT id FROM distributions WHERE org_id = ?1 ORDER BY record_date DESC, rowid DESC LIMIT 100) ORDER BY s.legal_name`,
      )
      .bind(access.orgId),
  ]);
  type Head = { id: string; targetName: string; declared: string; recordDate: string; payOn: string; status: "draft" | "pending" | "approved" | "rejected" | "cancelled"; pool_id: string | null };
  return (heads?.results as Head[]).flatMap(({ pool_id: poolId, ...head }) => {
    const seen = (lines?.results as LineRow[]).filter(
      (l) => l.distribution_id === head.id && decide(access, "distribution.read", { resourceId: head.id, poolId, ownerId: l.user_id }).allowed,
    );
    return seen.length === 0
      ? []
      : [{ ...head, lines: seen.map((l) => ({ shareholderId: l.shareholder_id, legalName: l.legal_name, quantity: l.quantity, gross: String(l.gross), withholding: String(l.withholding), net: String(l.gross - l.withholding) })) }];
  });
}
