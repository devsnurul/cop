import type { expenseInputSchema, Investment, investmentInputSchema, investmentMoneySchema, investmentSaleSchema, Operation, valuationInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import type { Definition } from "../approvals/operations";
import type { Access } from "../authorization/access";
import { credit, debit, post } from "../capital/operations";
import { mustHaveCash, readPool, type PoolState } from "../capital/pool";

type In<T extends z.ZodType> = z.output<T>;
/** Every payload carries its fund, so rules about one fund or investment apply to the approval too. */
type Of<T extends z.ZodType> = In<T> & { poolId: string };

export async function findInvestment(db: D1Database, orgId: string, id: string) {
  const row = await db.prepare("SELECT id, pool_id, name FROM investments WHERE org_id = ? AND id = ?").bind(orgId, id).first<{ id: string; pool_id: string; name: string }>();
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  return row;
}

/** Without a fund this is an individual investment, which gets its own participants. */
export async function addInvestment(db: D1Database, ctx: AuditContext, access: Access, input: In<typeof investmentInputSchema>) {
  const { orgId, userId } = access;
  if (input.poolId) {
    const pool = await db.prepare("SELECT kind FROM pools WHERE org_id = ? AND id = ?").bind(orgId, input.poolId).first<{ kind: string }>();
    if (!pool) throw new AppError(404, "NOT_FOUND", "Not found.");
    if (pool.kind === "direct") throw new AppError(422, "ONE_ONLY", "An individual investment can't hold another one.");
  }
  if (input.managerMembershipId) {
    const manager = await db.prepare("SELECT 1 FROM memberships WHERE org_id = ? AND id = ? AND status = 'active'").bind(orgId, input.managerMembershipId).first();
    if (!manager) throw new AppError(404, "NOT_FOUND", "Not found.");
  }
  const id = crypto.randomUUID();
  const poolId = input.poolId ?? crypto.randomUUID();
  return {
    result: { id },
    statements: [
      ...(input.poolId ? [] : [insertPool(db, orgId, poolId, input.name, "direct", input.ownershipMode)]),
      db
        .prepare(
          `INSERT INTO investments (org_id, id, pool_id, name, category, manager_membership_id, start_date, expected_end_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(orgId, id, poolId, input.name, input.category, input.managerMembershipId, input.startDate, input.expectedEndDate, Date.now()),
      auditInsert(db, ctx, { action: "investment.created", actorId: userId, orgId, resourceType: "investment", resourceId: id, metadata: { ...input, poolId } }),
    ],
  };
}
export const insertPool = (db: D1Database, orgId: string, id: string, name: string, kind: "fund" | "direct", mode: "fixed" | "dynamic") =>
  db.prepare("INSERT INTO pools (org_id, id, name, kind, ownership_mode, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(orgId, id, name, kind, mode, Date.now());

const mustFind = (state: PoolState, id: string) => {
  const found = state.investments.find((i) => i.id === id);
  if (!found) throw new AppError(404, "NOT_FOUND", "Not found.");
  return found;
};
const mustHaveHolders = (state: PoolState) => {
  if (state.totalUnits === 0n) throw new AppError(409, "NO_HOLDERS", "Nobody holds units in this fund yet, so nobody would own this money.");
};

type Keys = Extract<Operation, "investment_funding" | "investment_income" | "investment_sale" | "investment_valuation" | "expense">;
export const INVESTMENT_OPERATIONS: Record<Keys, Definition> = {
  investment_funding: {
    permission: "investment.approve",
    onApprove: async (db, request) => {
      const { poolId, investmentId, amount, date, description } = request.payload as Of<typeof investmentMoneySchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      mustFind(state, investmentId);
      mustHaveCash(state, BigInt(amount));
      return [
        state.unchanged,
        ...post(db, request, { date, description, sourceType: "investment_funding" }, [...debit("investment_cost", BigInt(amount), { poolId, investmentId }), ...credit("bank", BigInt(amount), { poolId })]),
      ];
    },
  },
  investment_income: {
    permission: "investment.approve",
    onApprove: async (db, request) => {
      const { poolId, investmentId, amount, date, description } = request.payload as Of<typeof investmentMoneySchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      mustHaveHolders(state);
      return [
        state.unchanged,
        ...post(db, request, { date, description, sourceType: "investment_income" }, [...debit("bank", BigInt(amount), { poolId }), ...credit("investment_income", BigInt(amount), { poolId, investmentId })]),
      ];
    },
  },
  expense: {
    permission: "expense.approve",
    onApprove: async (db, request) => {
      const { poolId, investmentId, amount, date, description } = request.payload as In<typeof expenseInputSchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      mustHaveCash(state, BigInt(amount));
      return [
        state.unchanged,
        ...post(db, request, { date, description, sourceType: "expense" }, [
          ...debit(investmentId ? "investment_expense" : "operating_expense", BigInt(amount), { poolId, investmentId }), ...credit("bank", BigInt(amount), { poolId }),
        ]),
      ];
    },
  },
  investment_valuation: {
    permission: "investment.approve",
    onApprove: async (db, request) => {
      const { poolId, investmentId, value, valuedOn, method } = request.payload as Of<typeof valuationInputSchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      const investment = mustFind(state, investmentId);
      if (investment.cost === 0n) throw new AppError(409, "NOT_FUNDED", "No money is invested here now, so there is nothing to value.");
      if (investment.valuedOn && valuedOn < investment.valuedOn) throw new AppError(409, "OLDER_VALUE", "There is already a newer valuation.");
      const change = BigInt(value) - investment.cost - investment.change;
      const about = { poolId, investmentId };
      return [
        state.unchanged,
        db
          .prepare("INSERT INTO investment_valuations (org_id, id, investment_id, value, valued_on, method, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(request.orgId, crypto.randomUUID(), investmentId, Number(value), valuedOn, method, Date.now()),
        ...(change === 0n
          ? []
          : post(db, request, { date: valuedOn, description: `Valuation of ${investment.name}`, sourceType: "investment_valuation" },
              change > 0n
                ? [...debit("valuation_adjustment", change, about), ...credit("unrealized_reserve", change, about)]
                : [...debit("unrealized_reserve", -change, about), ...credit("valuation_adjustment", -change, about)])),
      ];
    },
  },
  investment_sale: {
    permission: "investment.approve",
    onApprove: async (db, request) => {
      const { poolId, investmentId, amount, date, description, costSold } = request.payload as Of<typeof investmentSaleSchema>;
      const state = await readPool(db, request.orgId, poolId, request.today);
      const investment = mustFind(state, investmentId);
      const proceeds = BigInt(amount);
      const cost = costSold === null ? investment.cost : BigInt(costSold);
      if (cost > investment.cost || cost === 0n) throw new AppError(409, "MORE_THAN_COST", "This is more than what is invested here.");
      const about = { poolId, investmentId };
      // The paper gain or loss on the sold part is taken back, so the result is counted once, as realized.
      const paper = (investment.change * cost) / investment.cost;
      return [
        state.unchanged,
        ...post(db, request, { date, description, sourceType: "investment_sale" }, [
          ...debit("bank", proceeds, { poolId }),
          ...credit("investment_cost", cost, about),
          ...(proceeds > cost ? credit("realized_gain", proceeds - cost, about) : debit("realized_loss", cost - proceeds, about)),
          ...(paper > 0n ? [...debit("unrealized_reserve", paper, about), ...credit("valuation_adjustment", paper, about)] : []),
          ...(paper < 0n ? [...debit("valuation_adjustment", -paper, about), ...credit("unrealized_reserve", -paper, about)] : []),
        ]),
      ];
    },
  },
};

/** Cost, value and result of each investment, from its own ledger lines. */
export async function listInvestments(db: D1Database, orgId: string, poolId: string | null = null): Promise<Investment[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.pool_id AS poolId, p.name AS poolName, p.kind AS poolKind, i.name, i.category, u.name AS manager, i.start_date AS startDate, i.expected_end_date AS expectedEndDate,
              CAST(COALESCE(b.cost, 0) AS TEXT) AS cost, CAST(COALESCE(b.cost + b.change, 0) AS TEXT) AS value, CAST(COALESCE(b.change, 0) AS TEXT) AS paperChange,
              CAST(COALESCE(b.invested, 0) AS TEXT) AS invested, CAST(COALESCE(b.realized, 0) AS TEXT) AS realized,
              (SELECT MAX(valued_on) FROM investment_valuations v WHERE v.org_id = i.org_id AND v.investment_id = i.id) AS lastValued,
              CASE WHEN COALESCE(b.invested, 0) = 0 THEN 'planned' WHEN b.cost = 0 THEN 'exited' ELSE 'active' END AS status
       FROM investments i JOIN pools p ON p.org_id = i.org_id AND p.id = i.pool_id
       LEFT JOIN memberships mm ON mm.org_id = i.org_id AND mm.id = i.manager_membership_id LEFT JOIN users u ON u.id = mm.user_id
       LEFT JOIN (
         SELECT l.investment_id,
                SUM(CASE WHEN m.event_key = 'investment_cost' THEN l.debit - l.credit ELSE 0 END) AS cost,
                SUM(CASE WHEN m.event_key = 'investment_cost' THEN l.debit ELSE 0 END) AS invested,
                SUM(CASE WHEN m.event_key = 'valuation_adjustment' THEN l.debit - l.credit ELSE 0 END) AS change,
                SUM(CASE WHEN m.event_key IN ('investment_income', 'realized_gain', 'realized_loss', 'investment_expense') THEN l.credit - l.debit ELSE 0 END) AS realized
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
         JOIN account_mappings m ON m.org_id = l.org_id AND m.account_id = l.account_id
         WHERE l.org_id = ?1 AND l.investment_id IS NOT NULL GROUP BY l.investment_id
       ) b ON b.investment_id = i.id
       WHERE i.org_id = ?1 AND (?2 IS NULL OR i.pool_id = ?2) ORDER BY i.created_at DESC`,
    )
    .bind(orgId, poolId)
    .all<Investment>();
  return results;
}
