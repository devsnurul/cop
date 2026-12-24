import type { Commitment, Fund } from "@cop/contracts";
import { today } from "../../platform/dates";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { listInvestments } from "../investments/service";
import { readPool, type PoolState } from "./pool";

const HOLDER = "JOIN shareholders s ON s.org_id = t.org_id AND s.id = t.shareholder_id LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id";

const summary = (s: PoolState): Fund => ({
  ...s.pool, netAssets: String(s.netAssets), cash: String(s.cash), capital: String(s.capital), paperGain: String(s.paperGain), paperChange: String(s.paperChange),
  realizedProfit: String(s.realizedProfit), distributable: String(s.distributable), totalUnits: String(s.totalUnits), blocked: s.blocked,
});

/** Funds this person may see: all, the ones they manage, or the ones they hold units in. */
export async function visibleFunds(db: D1Database, access: Access): Promise<string[]> {
  const { results } = await db
    .prepare(
      `SELECT p.id, EXISTS (SELECT 1 FROM (SELECT pool_id, shareholder_id FROM pool_unit_transactions WHERE org_id = ?1 UNION SELECT pool_id, shareholder_id FROM commitments WHERE org_id = ?1
                UNION SELECT pool_id, shareholder_id FROM contributions WHERE org_id = ?1) h
                JOIN shareholders s ON s.org_id = ?1 AND s.id = h.shareholder_id JOIN memberships m ON m.org_id = ?1 AND m.id = s.membership_id WHERE h.pool_id = p.id AND m.user_id = ?2) AS mine
       FROM pools p WHERE p.org_id = ?1 ORDER BY p.created_at DESC`,
    )
    .bind(access.orgId, access.userId)
    .all<{ id: string; mine: number }>();
  return results.filter((p) => decide(access, "fund.read", { poolId: p.id, resourceId: p.id, ownerId: p.mine ? access.userId : null }).allowed).map((p) => p.id);
}

export async function listFunds(db: D1Database, access: Access): Promise<Fund[]> {
  const ids = await visibleFunds(db, access);
  return Promise.all(ids.map(async (id) => summary(await readPool(db, access.orgId, id, today(access.timezone)))));
}

export async function fundDetails(db: D1Database, access: Access, id: string) {
  const [state, commitments, investments, { results: people }] = await Promise.all([
    readPool(db, access.orgId, id, today(access.timezone)),
    listCommitments(db, access, id),
    listInvestments(db, access.orgId, id),
    db
      .prepare(
        `SELECT s.id, s.legal_name, m.user_id, CAST(COALESCE((SELECT SUM(amount) FROM contributions c WHERE c.org_id = s.org_id AND c.pool_id = ?2 AND c.shareholder_id = s.id), 0) AS TEXT) AS paid
         FROM shareholders s LEFT JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id WHERE s.org_id = ?1 ORDER BY s.legal_name`,
      )
      .bind(access.orgId, id)
      .all<{ id: string; legal_name: string; user_id: string | null; paid: string }>(),
  ]);
  const holders = people
    .filter((p) => decide(access, "ownership.read", { poolId: id, resourceId: p.id, ownerId: p.user_id }).allowed)
    .map((p) => {
      const mine = commitments.filter((c) => c.shareholderId === p.id && !c.cancelled);
      const add = (key: "amount" | "outstanding") => mine.reduce((sum, c) => sum + BigInt(c[key]), 0n).toString();
      return { shareholderId: p.id, legalName: p.legal_name, units: String(state.units.get(p.id) ?? 0n), capital: String(state.capitalOf(p.id)), committed: add("amount"), paid: p.paid, outstanding: add("outstanding") };
    })
    .filter((h) => h.units !== "0" || h.committed !== "0" || h.paid !== "0" || h.capital !== "0");
  return { ...summary(state), holders, investments };
}

export async function listCommitments(db: D1Database, access: Access, poolId: string | null = null): Promise<Commitment[]> {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.pool_id AS poolId, p.name AS poolName, t.shareholder_id AS shareholderId, s.legal_name AS legalName, m.user_id, t.amount,
              COALESCE((SELECT SUM(amount) FROM contributions c WHERE c.org_id = t.org_id AND c.commitment_id = t.id), 0) AS paid, t.due_date AS dueDate, t.cancelled_at
       FROM commitments t JOIN pools p ON p.org_id = t.org_id AND p.id = t.pool_id ${HOLDER}
       WHERE t.org_id = ?1 AND (?2 IS NULL OR t.pool_id = ?2) ORDER BY t.due_date DESC, s.legal_name LIMIT 1000`,
    )
    .bind(access.orgId, poolId)
    .all<{ id: string; poolId: string; poolName: string; shareholderId: string; legalName: string; user_id: string | null; amount: number; paid: number; dueDate: string; cancelled_at: number | null }>();
  return results
    .filter((r) => decide(access, "contribution.read", { poolId: r.poolId, resourceId: r.id, ownerId: r.user_id }).allowed)
    .map(({ user_id: _user, cancelled_at, amount, paid, ...r }) => ({ ...r, amount: String(amount), paid: String(paid), outstanding: cancelled_at === null ? String(amount - paid) : "0", cancelled: cancelled_at !== null }));
}

export async function listContributions(db: D1Database, access: Access, limit = 200) {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.pool_id AS poolId, p.name AS poolName, t.shareholder_id AS shareholderId, s.legal_name AS legalName, m.user_id, CAST(t.amount AS TEXT) AS amount,
              t.received_on AS receivedOn, t.method, t.reference, p.ownership_mode AS mode, (SELECT CAST(u.delta_units AS TEXT) FROM pool_unit_transactions u WHERE u.org_id = t.org_id AND u.source_id = t.id) AS units
       FROM contributions t JOIN pools p ON p.org_id = t.org_id AND p.id = t.pool_id ${HOLDER}
       WHERE t.org_id = ? ORDER BY t.received_on DESC, t.created_at DESC LIMIT ?`,
    )
    .bind(access.orgId, limit)
    .all<{ id: string; poolId: string; poolName: string; shareholderId: string; legalName: string; user_id: string | null; amount: string; receivedOn: string; method: "cash"; reference: string; mode: string; units: string | null }>();
  return results
    .filter((r) => decide(access, "contribution.read", { poolId: r.poolId, resourceId: r.id, ownerId: r.user_id }).allowed)
    .map(({ user_id: _user, mode, ...r }) => ({ ...r, awaitingUnits: mode === "dynamic" && r.units === null }));
}

export async function listPayouts(db: D1Database, access: Access, limit = 300) {
  const { results } = await db
    .prepare(
      `SELECT t.id, t.kind, t.pool_id AS poolId, p.name AS poolName, t.shareholder_id AS shareholderId, s.legal_name AS legalName, m.user_id, CAST(t.amount AS TEXT) AS amount,
              t.due_on AS dueOn, t.paid_on AS paidOn, t.reference
       FROM payouts t LEFT JOIN pools p ON p.org_id = t.org_id AND p.id = t.pool_id ${HOLDER}
       WHERE t.org_id = ? ORDER BY t.paid_on IS NOT NULL, t.due_on DESC, s.legal_name LIMIT ?`,
    )
    .bind(access.orgId, limit)
    .all<{ id: string; kind: "withdrawal"; poolId: string | null; poolName: string | null; shareholderId: string; legalName: string; user_id: string | null; amount: string; dueOn: string; paidOn: string | null; reference: string | null }>();
  return results
    .filter((r) => decide(access, "payment.read", { poolId: r.poolId, resourceId: r.id, ownerId: r.user_id }).allowed)
    .map(({ user_id: _user, poolId: _pool, ...r }) => r);
}
