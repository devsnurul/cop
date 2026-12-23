import type { Account } from "@cop/contracts";
import { AppError } from "../../platform/errors";
import { guard } from "../../platform/guard";
import type { EventKey } from "../accounting/chart";

const max0 = (value: bigint) => (value > 0n ? value : 0n);
const sum = (values: Iterable<bigint>) => [...values].reduce((total, v) => total + v, 0n);
/** One unit costs 100 BDT in a fund that nobody holds yet. Units are in millionths. */
const FIRST_PRICE = 10_000n;
const MILLION = 1_000_000n;

export type PoolState = Awaited<ReturnType<typeof readPool>>;

/**
 * Everything that decides a fund's value, read at one moment. `unchanged` stops a batch if any of it has changed since.
 * Every figure comes from posted entries and unit movements. Nothing is stored twice.
 */
export async function readPool(db: D1Database, orgId: string, poolId: string, today: string) {
  const all = await db.batch([
    db.prepare("SELECT id, name, kind, ownership_mode FROM pools WHERE org_id = ? AND id = ?").bind(orgId, poolId),
    db
      .prepare(
        `SELECT (SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?1) AS entry_no,
                (SELECT COUNT(*) FROM pool_unit_transactions WHERE org_id = ?1 AND pool_id = ?2) AS movements,
                (SELECT max_valuation_days FROM organizations WHERE id = ?1) AS max_days,
                EXISTS (SELECT 1 FROM distributions WHERE org_id = ?1 AND target_type = 'pool' AND target_id = ?2
                  AND (status = 'pending' OR (status = 'approved' AND record_date >= ?3))) AS frozen`,
      )
      .bind(orgId, poolId, today),
    db
      .prepare(
        `SELECT a.type, l.account_id, l.investment_id, l.shareholder_id, CAST(SUM(l.debit - l.credit) AS TEXT) AS net
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
         JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id
         WHERE l.org_id = ? AND l.pool_id = ? GROUP BY l.account_id, l.investment_id, l.shareholder_id`,
      )
      .bind(orgId, poolId),
    db.prepare("SELECT event_key, account_id FROM account_mappings WHERE org_id = ?").bind(orgId),
    db
      .prepare(
        `SELECT shareholder_id, CAST(SUM(delta_units) AS TEXT) AS units FROM pool_unit_transactions
         WHERE org_id = ? AND pool_id = ? GROUP BY shareholder_id HAVING SUM(delta_units) > 0 ORDER BY shareholder_id`,
      )
      .bind(orgId, poolId),
    // Money just invested is worth what was paid, so the first funding counts as a valuation. Later funding does not.
    db
      .prepare(
        `SELECT i.id, i.name, COALESCE(
           (SELECT MAX(valued_on) FROM investment_valuations v WHERE v.org_id = i.org_id AND v.investment_id = i.id),
           (SELECT MIN(e.entry_date) FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
            WHERE l.org_id = i.org_id AND l.pool_id = i.pool_id AND l.investment_id = i.id)) AS valued_on
         FROM investments i WHERE i.org_id = ? AND i.pool_id = ?`,
      )
      .bind(orgId, poolId),
  ]);
  const rows = <T>(index: number) => (all[index]?.results ?? []) as T[];
  const [pool] = rows<{ id: string; name: string; kind: "fund" | "direct"; ownership_mode: "fixed" | "dynamic" }>(0);
  const [version] = rows<{ entry_no: number; movements: number; max_days: number; frozen: number }>(1);
  if (!pool || !version) throw new AppError(404, "NOT_FOUND", "Not found.");
  const balances = rows<{ type: Account["type"]; account_id: string; investment_id: string | null; shareholder_id: string | null; net: string }>(2).map((b) => ({ ...b, net: BigInt(b.net) }));
  const accounts = new Map(rows<{ event_key: EventKey; account_id: string }>(3).map((m) => [m.event_key, m.account_id]));
  const units = new Map(rows<{ shareholder_id: string; units: string }>(4).map((u) => [u.shareholder_id, BigInt(u.units)]));

  type Balance = (typeof balances)[number];
  const total = (test: (b: Balance) => boolean) => sum(balances.filter(test).map((b) => b.net));
  const of = (key: EventKey, more: (b: Balance) => boolean = () => true) => total((b) => b.account_id === accounts.get(key) && more(b));
  const investments = rows<{ id: string; name: string; valued_on: string | null }>(5).map((i) => {
    const mine = (b: Balance) => b.investment_id === i.id;
    return { id: i.id, name: i.name, valuedOn: i.valued_on, cost: of("investment_cost", mine), change: of("valuation_adjustment", mine) };
  });
  const netAssets = total((b) => b.type === "asset" || b.type === "liability");
  const totalUnits = sum(units.values());
  const paperGain = sum(investments.map((i) => max0(i.change)));
  const oldest = new Date(Date.parse(today) - version.max_days * 86_400_000).toISOString().slice(0, 10);
  const stale = investments.find((i) => i.cost > 0n && (i.valuedOn === null || i.valuedOn < oldest));
  /** Why units can't be issued or redeemed now. */
  const blocked = version.frozen
    ? "A distribution is fixing who holds what. Units can change again the day after it."
    : stale
      ? `"${stale.name}" needs a new valuation first. The last one is more than ${version.max_days} days old.`
      : null;

  return {
    pool: { id: pool.id, name: pool.name, kind: pool.kind, ownershipMode: pool.ownership_mode },
    netAssets, totalUnits, paperGain, blocked, units, investments,
    paperChange: sum(investments.map((i) => i.change)),
    capital: -of("shareholder_capital"),
    capitalOf: (shareholderId: string) => -of("shareholder_capital", (b) => b.shareholder_id === shareholderId),
    /** Bank balance less what is already owed out of it. */
    freeCash: of("bank") + of("distributions_payable") + of("withholding_payable") + of("awaiting_units"),
    cash: of("bank"),
    realizedProfit: -total((b) => b.type === "income" || b.type === "expense"),
    /** Profit made, less what was paid out of it. Paper gains are never in it. */
    distributable: max0(-(total((b) => b.type === "income" || b.type === "expense") + of("retained_earnings"))),
    unchanged: guard(
      db,
      `(SELECT COALESCE(MAX(entry_no), 0) FROM journal_entries WHERE org_id = ?1) = ?3
       AND (SELECT COUNT(*) FROM pool_unit_transactions WHERE org_id = ?1 AND pool_id = ?2) = ?4`,
      orgId, poolId, version.entry_no, version.movements,
    ),
  };
}

/** Units for this much money, at today's value per unit. Rounded down, so existing holders never lose. */
export function unitsFor(state: PoolState, amount: bigint): bigint {
  if (state.totalUnits === 0n) {
    if (state.netAssets !== 0n) throw new AppError(409, "NO_HOLDERS", "This fund has value but nobody holds units, so a price can't be set.");
    return (amount * MILLION) / FIRST_PRICE;
  }
  if (state.netAssets <= 0n) throw new AppError(409, "NO_VALUE", "This fund has no value left, so units have no price.");
  const units = (amount * state.totalUnits) / state.netAssets;
  if (units === 0n) throw new AppError(422, "TOO_SMALL", "This amount is too small to buy any units.");
  return units;
}

/** What a holder gets for some units, and where it comes from. Paper gains stay in the fund; paper losses count. */
export function redemption(state: PoolState, shareholderId: string, units: bigint) {
  const held = state.units.get(shareholderId) ?? 0n;
  if (units > held) throw new AppError(409, "NOT_ENOUGH_UNITS", "The shareholder does not have that many units.");
  if (units === state.totalUnits && state.paperGain > 0n) {
    throw new AppError(409, "PAPER_GAIN_LEFT", "Nobody would hold the paper gains that stay behind. Sell or revalue the investments first.");
  }
  const payment = max0(((state.netAssets - state.paperGain) * units) / state.totalUnits);
  if (payment === 0n) throw new AppError(409, "NO_VALUE", "These units have no realized value to pay out.");
  const capital = (state.capitalOf(shareholderId) * units) / held;
  return { payment, capital, gain: max0(payment - capital), shortfall: max0(capital - payment) };
}

export function mustHaveCash(state: PoolState, amount: bigint) {
  if (state.freeCash < amount) throw new AppError(409, "NOT_ENOUGH_CASH", "The fund does not have enough free cash for this.");
}
