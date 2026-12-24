import type { Account, Dashboard, FinancialStatements, ShareholderStatement } from "@cop/contracts";
import { today } from "../../platform/dates";
import type { EventKey } from "../accounting/chart";
import type { Access } from "../authorization/access";
import { readPool, redemption, type PoolState } from "../capital/pool";
import { listCommitments, listFunds } from "../capital/reads";
import { listInvestments } from "../investments/service";
import type { ShareholderRow } from "../shareholders/service";

const add = (values: bigint[]) => values.reduce((sum, v) => sum + v, 0n);
type Net = { code: string; name: string; type: Account["type"]; event: EventKey | null; before: bigint; during: bigint };

/** What each account held before `from`, and what changed from then to `to`. Debits are positive. */
async function nets(db: D1Database, orgId: string, from: string, to: string, poolId: string | undefined): Promise<Net[]> {
  const { results } = await db
    .prepare(
      `SELECT a.code, a.name, a.type, (SELECT MIN(event_key) FROM account_mappings m WHERE m.org_id = a.org_id AND m.account_id = a.id) AS event,
              CAST(COALESCE(SUM(CASE WHEN e.entry_date < ?2 THEN l.debit - l.credit END), 0) AS TEXT) AS before,
              CAST(COALESCE(SUM(CASE WHEN e.entry_date >= ?2 THEN l.debit - l.credit END), 0) AS TEXT) AS during
       FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted' AND e.entry_date <= ?3
       JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id
       WHERE l.org_id = ?1 AND (?4 IS NULL OR l.pool_id = ?4) GROUP BY a.id ORDER BY a.code`,
    )
    .bind(orgId, from, to, poolId ?? null)
    .all<Omit<Net, "before" | "during"> & { before: string; during: string }>();
  return results.map((r) => ({ ...r, before: BigInt(r.before), during: BigInt(r.during) }));
}

const GROUPS: Record<string, "investing" | "financing"> = {
  investment_funding: "investing", investment_sale: "investing", contribution: "financing", payout: "financing",
};

export async function statements(db: D1Database, orgId: string, range: { from: string; to: string; poolId?: string | undefined }): Promise<FinancialStatements> {
  const { from, to, poolId } = range;
  const [all, { results: flows }] = await Promise.all([
    nets(db, orgId, from, to, poolId),
    db
      .prepare(
        `SELECT CASE WHEN o.source_type = 'opening_balance' THEN o.source_type ELSE e.source_type END AS source, CAST(SUM(l.debit - l.credit) AS TEXT) AS amount
         FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
         LEFT JOIN journal_entries o ON o.org_id = e.org_id AND o.id = e.reversal_of
         WHERE l.org_id = ?1 AND e.entry_date BETWEEN ?2 AND ?3 AND (?4 IS NULL OR l.pool_id = ?4)
           AND l.account_id IN (SELECT account_id FROM account_mappings WHERE org_id = ?1 AND event_key IN ('bank', 'cash')) GROUP BY 1 ORDER BY 1`,
      )
      .bind(orgId, from, to, poolId ?? null)
      .all<{ source: string; amount: string }>(),
  ]);
  const lines = (types: Account["type"][], value: (n: Net) => bigint) =>
    all.filter((n) => types.includes(n.type)).map((n) => ({ code: n.code, name: n.name, amount: value(n) })).filter((l) => l.amount !== 0n);
  const text = (list: { code: string; name: string; amount: bigint }[]) => list.map((l) => ({ ...l, amount: l.amount.toString() }));
  const total = (list: { amount: bigint }[]) => add(list.map((l) => l.amount));

  const income = lines(["income"], (n) => -n.during);
  const expenses = lines(["expense"], (n) => n.during);
  const direct = add(all.filter((n) => n.event === "investment_expense" || n.event === "realized_loss").map((n) => n.during));
  const assets = lines(["asset"], (n) => n.before + n.during);
  const liabilities = lines(["liability"], (n) => -(n.before + n.during));
  const equity = lines(["equity"], (n) => -(n.before + n.during));
  const profitToDate = -add(all.filter((n) => n.type === "income" || n.type === "expense").map((n) => n.before + n.during));
  const isCash = (n: Net) => n.event === "bank" || n.event === "cash";
  // Money brought in from old books was there before. It did not come in during these dates.
  const broughtIn = add(flows.filter((f) => f.source === "opening_balance").map((f) => BigInt(f.amount)));
  const opening = add(all.filter(isCash).map((n) => n.before)) + broughtIn;
  const closing = opening - broughtIn + add(all.filter(isCash).map((n) => n.during));
  return {
    from, to,
    income: { income: text(income), expenses: text(expenses), grossProfit: (total(income) - direct).toString(), netProfit: (total(income) - total(expenses)).toString() },
    balance: {
      assets: text(assets), liabilities: text(liabilities), equity: text(equity), profitToDate: profitToDate.toString(),
      totalAssets: total(assets).toString(), totalLiabilities: total(liabilities).toString(), totalEquity: (total(equity) + profitToDate).toString(),
    },
    cash: {
      opening: opening.toString(), closing: closing.toString(),
      groups: (["operating", "investing", "financing"] as const).map((group) => {
        const mine = flows.filter((f) => f.source !== "opening_balance" && (GROUPS[f.source] ?? "operating") === group);
        return { group, lines: mine, total: add(mine.map((f) => BigInt(f.amount))).toString() };
      }),
    },
  };
}

const share = (state: PoolState, units: bigint) => (state.totalUnits === 0n || state.netAssets <= 0n ? 0n : (state.netAssets * units) / state.totalUnits);
function payable(state: PoolState, id: string, units: bigint): bigint {
  if (units === 0n || state.blocked) return 0n;
  try {
    return redemption(state, id, units).payment;
  } catch {
    return 0n; // Nothing can be paid out now, such as when nothing is realized.
  }
}

export async function shareholderStatement(db: D1Database, access: Access, person: ShareholderRow): Promise<ShareholderStatement> {
  const { orgId } = access;
  const date = today(access.timezone);
  const [pools, shares, movements] = await db.batch([
    db
      .prepare(
        `SELECT id AS poolId, name FROM pools WHERE org_id = ?1 AND id IN (SELECT pool_id FROM pool_unit_transactions WHERE org_id = ?1 AND shareholder_id = ?2
           UNION SELECT pool_id FROM contributions WHERE org_id = ?1 AND shareholder_id = ?2 UNION SELECT pool_id FROM commitments WHERE org_id = ?1 AND shareholder_id = ?2) ORDER BY name`,
      )
      .bind(orgId, person.id),
    db
      .prepare(
        `SELECT c.name AS className, CAST(SUM(CASE WHEN t.shareholder_id = ?2 THEN t.delta_shares ELSE 0 END) AS TEXT) AS shares, CAST(SUM(t.delta_shares) AS TEXT) AS total
         FROM share_transactions t JOIN share_classes c ON c.org_id = t.org_id AND c.id = t.share_class_id WHERE t.org_id = ?1 GROUP BY c.id
         HAVING SUM(CASE WHEN t.shareholder_id = ?2 THEN t.delta_shares ELSE 0 END) > 0 ORDER BY c.name`,
      )
      .bind(orgId, person.id),
    db
      .prepare(
        `SELECT * FROM (
           SELECT c.received_on AS date, 'contribution' AS kind, p.name AS fund, c.pool_id AS poolId, c.amount, c.reference AS note, 1 AS paid, c.created_at FROM contributions c JOIN pools p ON p.org_id = c.org_id AND p.id = c.pool_id WHERE c.org_id = ?1 AND c.shareholder_id = ?2
           UNION ALL
           SELECT e.entry_date, 'opening', p.name, l.pool_id, l.credit, '', 1, e.created_at FROM journal_entries e JOIN journal_lines l ON l.org_id = e.org_id AND l.entry_id = e.id AND l.shareholder_id = ?2
           JOIN pools p ON p.org_id = l.org_id AND p.id = l.pool_id
           WHERE e.org_id = ?1 AND e.source_type = 'opening_balance' AND e.status = 'posted' AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.org_id = e.org_id AND r.reversal_of = e.id)
           UNION ALL
           SELECT COALESCE(o.paid_on, o.due_on), o.kind, p.name, o.pool_id, o.amount, CASE WHEN o.paid_on IS NULL THEN 'Not paid yet' ELSE COALESCE(o.reference, '') END, o.paid_on IS NOT NULL, o.created_at
           FROM payouts o LEFT JOIN pools p ON p.org_id = o.org_id AND p.id = o.pool_id WHERE o.org_id = ?1 AND o.shareholder_id = ?2)
         ORDER BY date DESC, created_at DESC`,
      )
      .bind(orgId, person.id),
  ]);
  type Move = { date: string; kind: "opening" | "contribution" | "withdrawal" | "capital_return" | "distribution"; fund: string | null; poolId: string | null; amount: number; note: string; paid: number };
  const moves = (movements?.results ?? []) as Move[];
  const owed = (await listCommitments(db, access)).filter((c) => c.shareholderId === person.id);
  const funds = await Promise.all(
    ((pools?.results ?? []) as { poolId: string; name: string }[]).map(async ({ poolId, name }) => {
      const state = await readPool(db, orgId, poolId, date);
      const units = state.units.get(person.id) ?? 0n;
      const sum = (...kinds: Move["kind"][]) => add(moves.filter((m) => m.poolId === poolId && m.paid === 1 && kinds.includes(m.kind)).map((m) => BigInt(m.amount))).toString();
      return {
        poolId, name, units: units.toString(), totalUnits: state.totalUnits.toString(), value: share(state, units).toString(), withdrawable: payable(state, person.id, units).toString(),
        capital: state.capitalOf(person.id).toString(), contributed: sum("opening", "contribution"), withdrawn: sum("withdrawal", "capital_return"), profitPaid: sum("distribution"),
        outstanding: add(owed.filter((c) => c.poolId === poolId).map((c) => BigInt(c.outstanding))).toString(),
      };
    }),
  );
  return {
    legalName: person.legal_name, date, funds, shares: (shares?.results ?? []) as ShareholderStatement["shares"],
    movements: moves.map(({ date: on, kind, fund, amount, note, paid }) => ({ date: on, kind, fund, amount: String(amount), note, paid: paid === 1 })),
  };
}

const nextMonth = (month: string, by: number) => {
  const [year = 0, m = 1] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export async function dashboard(db: D1Database, access: Access): Promise<Dashboard> {
  const { orgId } = access;
  const date = today(access.timezone);
  const month = date.slice(0, 7);
  const first = nextMonth(month, -11);
  const [all, funds, investments, commitments, batch] = await Promise.all([
    nets(db, orgId, "0000-01-01", "9999-12-31", undefined),
    listFunds(db, access),
    listInvestments(db, orgId),
    listCommitments(db, access),
    db.batch([
      db.prepare("SELECT COUNT(*) AS n FROM approval_requests WHERE org_id = ? AND status = 'pending'").bind(orgId),
      db
        .prepare(
          `SELECT substr(e.entry_date, 1, 7) AS month, CAST(SUM(CASE WHEN a.type = 'income' THEN l.credit - l.debit ELSE 0 END) AS TEXT) AS income,
                  CAST(SUM(CASE WHEN a.type = 'expense' THEN l.debit - l.credit ELSE 0 END) AS TEXT) AS expenses, CAST(SUM(CASE WHEN m.event_key IN ('bank', 'cash') THEN l.debit - l.credit ELSE 0 END) AS TEXT) AS cash
           FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted' AND e.entry_date >= ?2
           JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id LEFT JOIN account_mappings m ON m.org_id = a.org_id AND m.account_id = a.id
           WHERE l.org_id = ?1 GROUP BY 1`,
        )
        .bind(orgId, `${first}-01`),
      db.prepare("SELECT substr(due_on, 1, 7) AS month, CAST(SUM(amount) AS TEXT) AS amount FROM payouts WHERE org_id = ? AND paid_on IS NULL GROUP BY 1").bind(orgId),
    ]),
  ]);
  const net = (n: Net) => n.before + n.during;
  const ofType = (...types: Account["type"][]) => add(all.filter((n) => types.includes(n.type)).map(net));
  const of = (...events: EventKey[]) => add(all.filter((n) => n.event !== null && events.includes(n.event)).map(net));
  const byMonth = new Map(((batch[1]?.results ?? []) as { month: string; income: string; expenses: string; cash: string }[]).map((m) => [m.month, m]));
  const months = Array.from({ length: 12 }, (_, i) => {
    const m = nextMonth(first, i);
    const found = byMonth.get(m) ?? { income: "0", expenses: "0", cash: "0" };
    return { month: m, income: found.income, expenses: found.expenses, profit: (BigInt(found.income) - BigInt(found.expenses)).toString(), cash: found.cash };
  });
  const cash = of("bank", "cash");
  const outstanding = commitments.filter((c) => !c.cancelled && c.outstanding !== "0");

  // The three full months before this one. Fewer would let one unusual month decide the estimate.
  const usual = add(months.slice(-4, -1).map((m) => BigInt(m.profit))) / 3n;
  const due = (batch[2]?.results ?? []) as { month: string; amount: string }[];
  let running = cash;
  const forecast = [1, 2, 3].map((i) => {
    const m = nextMonth(month, i);
    // Anything overdue or due this month is expected in the first month.
    const here = (when: string) => when === m || (i === 1 && when < m);
    const expectedIn = add(outstanding.filter((c) => here(c.dueDate.slice(0, 7))).map((c) => BigInt(c.outstanding)));
    const expectedOut = add(due.filter((d) => here(d.month)).map((d) => BigInt(d.amount)));
    running += expectedIn - expectedOut + usual;
    return { month: m, expectedIn: expectedIn.toString(), expectedOut: expectedOut.toString(), usualProfit: usual.toString(), cash: running.toString() };
  });

  const active = investments.filter((i) => i.status === "active");
  const worth = add(active.map((i) => BigInt(i.value)));
  const late = outstanding.filter((c) => c.dueDate < date).length;
  const risks = [
    ...active.filter((i) => active.length > 1 && BigInt(i.value) * 100n > worth * 40n).map((i) => `${i.name} is ${((BigInt(i.value) * 100n) / worth).toString()}% of everything invested.`),
    ...active.filter((i) => BigInt(i.value) * 100n < BigInt(i.cost) * 80n).map((i) => `${i.name} is worth over 20% less than it cost.`),
    ...active.filter((i) => i.expectedEndDate && i.expectedEndDate < date).map((i) => `${i.name} is past its expected end date.`),
    ...funds.filter((f) => f.blocked).map((f) => `${f.name}: ${f.blocked ?? ""}`),
    ...(late > 0 ? [`${late} ${late === 1 ? "commitment is" : "commitments are"} overdue.`] : []),
    ...(forecast.some((f) => BigInt(f.cash) < 0n) ? ["The estimate shows cash running out within three months."] : []),
  ];
  return {
    totals: {
      assets: ofType("asset").toString(), liabilities: (-ofType("liability")).toString(), equity: (-ofType("equity", "income", "expense")).toString(),
      capital: (-of("shareholder_capital")).toString(), cash: cash.toString(), invested: of("investment_cost").toString(), investmentValue: of("investment_cost", "valuation_adjustment").toString(),
      paperChange: of("valuation_adjustment").toString(), realizedProfit: (-ofType("income", "expense")).toString(), expenses: ofType("expense").toString(),
      outstanding: add(outstanding.map((c) => BigInt(c.outstanding))).toString(), payable: (-of("distributions_payable")).toString(),
    },
    pendingApprovals: (batch[0]?.results[0] as { n: number } | undefined)?.n ?? 0,
    months, funds, investments, risks, forecast,
  };
}
