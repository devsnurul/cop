import type { openingInputSchema } from "@cop/contracts";
import type { z } from "zod";
import type { AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard } from "../../platform/guard";
import type { ApprovedRequest } from "../approvals/operations";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { notFuture } from "../capital/requests";
import type { EventKey } from "./chart";
import { postEntry } from "./journal";
import { listAccounts, mustBeOpen } from "./service";

type Input = z.output<typeof openingInputSchema>;
export const OPENING = "opening_balance";
const refuse = (code: string, message: string) => new AppError(422, code, message);

/**
 * Nothing stands in this fund besides one entry and the units that came with it. An entry and its reversal cancel each other.
 * For the organization itself (`poolId` is null) only earlier opening balances count, because they add to what is already there.
 */
const UNTOUCHED = `NOT EXISTS (
    SELECT 1 FROM journal_lines l JOIN journal_entries e ON e.org_id = l.org_id AND e.id = l.entry_id AND e.status = 'posted'
    WHERE l.org_id = ?1 AND l.pool_id IS ?2 AND (?2 IS NOT NULL OR e.source_type = '${OPENING}') AND e.id <> ?3 AND e.reversal_of IS NULL
      AND NOT EXISTS (SELECT 1 FROM journal_entries r WHERE r.org_id = e.org_id AND r.reversal_of = e.id AND r.status = 'posted'))
  AND NOT EXISTS (SELECT 1 FROM pool_unit_transactions WHERE org_id = ?1 AND pool_id = ?2 AND source_id <> ?4 GROUP BY shareholder_id HAVING SUM(delta_units) <> 0)`;
/** Answers at once if it is not so, and gives a guard that keeps it true until the batch runs. */
async function mustBeUntouched(db: D1Database, problem: AppError, orgId: string, poolId: string | null, entryId = "", sourceId = "") {
  const found = await db.prepare(`SELECT ${UNTOUCHED} AS ok`).bind(orgId, poolId, entryId, sourceId).first<{ ok: number }>();
  if (!found?.ok) throw problem;
  return guard(db, UNTOUCHED, orgId, poolId, entryId, sourceId);
}
const notEmpty = (poolId: string | null) =>
  poolId === null
    ? new AppError(409, "ALREADY_RECORDED", "The organization's opening balances are already posted. To correct them, reverse that entry first.")
    : new AppError(409, "ALREADY_RECORDED", "This fund already has entries or holders. Opening balances can only go into an empty fund. If its opening balances were wrong, reverse that entry first.");

export async function askOpening(db: D1Database, ctx: AuditContext, access: Access, input: Input) {
  const { orgId } = access;
  const { poolId, date } = input;
  notFuture(access, date);
  await mustBeOpen(db, orgId, date);
  const [accounts, events, pool, holders, investments, waiting] = await Promise.all([
    listAccounts(db, orgId),
    db.prepare("SELECT account_id, event_key FROM account_mappings WHERE org_id = ?").bind(orgId).all<{ account_id: string; event_key: EventKey }>(),
    db.prepare("SELECT name, ownership_mode FROM pools WHERE org_id = ? AND id = ?").bind(orgId, poolId).first<{ name: string; ownership_mode: "fixed" | "dynamic" }>(),
    db.prepare("SELECT id, legal_name AS name FROM shareholders WHERE org_id = ? AND status = 'active'").bind(orgId).all<{ id: string; name: string }>(),
    db.prepare("SELECT id, name FROM investments WHERE org_id = ? AND pool_id = ?").bind(orgId, poolId).all<{ id: string; name: string }>(),
    db.prepare(`SELECT 1 FROM approval_requests WHERE org_id = ? AND operation = '${OPENING}' AND status = 'pending' AND payload_json ->> 'poolId' IS ?`).bind(orgId, poolId).first(),
  ]);
  if (poolId && !pool) throw refuse("UNKNOWN_POOL", "This fund does not exist.");
  if (waiting) throw new AppError(409, "ALREADY_WAITING", "Opening balances for this already wait for approval.");
  await mustBeUntouched(db, notEmpty(poolId), orgId, poolId);

  const accountOf = (event: EventKey) => events.results.find((e) => e.event_key === event)?.account_id;
  const [capital, cost] = [accountOf("shareholder_capital"), accountOf("investment_cost")];
  const lines = input.lines.map((line) => {
    const account = accounts.find((a) => a.id === line.accountId);
    if (!account) throw refuse("UNKNOWN_ACCOUNT", "One of these accounts does not exist.");
    const [isCapital, isCost] = [poolId !== null && account.id === capital, poolId !== null && account.id === cost];
    if (account.control && !isCapital && !isCost) {
      throw refuse("CONTROL_ACCOUNT", `"${account.name}" can't have an opening balance here. ${account.id === capital || account.id === cost ? "It belongs to a fund." : "Its records start in this system."}`);
    }
    if ((line.shareholderId !== null || line.units !== null) && !isCapital) throw refuse("WRONG_ACCOUNT", "Only shareholder capital has a shareholder and units.");
    if (line.investmentId !== null && !isCost) throw refuse("WRONG_ACCOUNT", "Only investments at cost have an investment.");
    const holder = holders.results.find((h) => h.id === line.shareholderId);
    const investment = investments.results.find((i) => i.id === line.investmentId);
    if (isCapital && (!holder || line.credit === null)) throw refuse("UNKNOWN_SHAREHOLDER", "Shareholder capital is a credit, and it needs an active shareholder.");
    if (isCost && (!investment || line.debit === null)) throw refuse("UNKNOWN_INVESTMENT", "Investments at cost is a debit, and it needs an investment of this fund.");
    return { ...line, account: `${account.code} ${account.name}`, shareholder: holder?.name ?? null, investment: investment?.name ?? null };
  });
  const owners = lines.filter((l) => l.shareholderId !== null);
  if (new Set(owners.map((l) => l.shareholderId)).size !== owners.length) throw refuse("TWICE", "A shareholder can have one line of capital.");
  if (poolId && owners.length === 0) throw refuse("NO_HOLDERS", "Say whose fund this is. Add the capital of each shareholder.");
  const given = owners.filter((l) => l.units !== null).length;
  if (given !== owners.length && (given > 0 || pool?.ownership_mode === "fixed")) {
    throw refuse("UNITS_MISSING", pool?.ownership_mode === "fixed" ? "This fund has fixed shares, so every shareholder needs a number of units." : "Give units to every shareholder, or to nobody.");
  }
  return prepareRequest(db, ctx, {
    orgId, operation: OPENING, createdBy: access.userId, amount: lines.reduce((sum, l) => sum + BigInt(l.debit ?? "0"), 0n),
    // Without units, everyone gets one for each 100 BDT of capital, as in a new fund. In millionths, that is 100 for each poisha.
    payload: { poolId, fund: pool?.name ?? null, date, lines: lines.map((l) => ({ ...l, units: l.shareholderId === null ? null : (l.units ?? (BigInt(l.credit ?? "0") * 100n).toString()) })) },
  });
}

/** One balanced entry, and in the same batch the units that say who owns the fund. */
export async function postOpening(db: D1Database, { orgId, id, payload, createdBy }: ApprovedRequest) {
  const { poolId, date, lines } = payload as Input;
  const owners = lines.filter((l) => l.units !== null).map((l) => ({ id: crypto.randomUUID(), holder: l.shareholderId, units: l.units }));
  return [
    await mustBeUntouched(db, notEmpty(poolId), orgId, poolId),
    ...postEntry(
      db,
      { orgId, id: crypto.randomUUID(), date, description: "Opening balances", createdBy, sourceType: OPENING, sourceId: id },
      lines.map((l) => ({ account: { id: l.accountId }, poolId, shareholderId: l.shareholderId, investmentId: l.investmentId, ...(l.debit ? { debit: l.debit } : { credit: l.credit ?? "0" }) })),
    ),
    ...(owners.length === 0 ? [] : [
      db
        .prepare(
          `INSERT INTO pool_unit_transactions (org_id, id, pool_id, shareholder_id, delta_units, kind, effective_date, source_id, created_at)
           SELECT ?1, value ->> 'id', ?2, value ->> 'holder', CAST(value ->> 'units' AS INTEGER), 'issue', ?3, ?4, ?5 FROM json_each(?6)`,
        )
        .bind(orgId, poolId, date, id, Date.now(), JSON.stringify(owners)),
    ]),
  ];
}

/** Takes the units back too. Only while nothing else happened in the fund, because later prices were worked out from these balances. */
export async function undoOpening(db: D1Database, orgId: string, entry: { id: string; sourceId: string }, reversal: { id: string; date: string }) {
  const line = await db.prepare("SELECT pool_id FROM journal_lines WHERE org_id = ? AND entry_id = ? LIMIT 1").bind(orgId, entry.id).first<{ pool_id: string | null }>();
  if (!line?.pool_id) return [];
  const used = new AppError(409, "FUND_IN_USE", "Other things already happened in this fund, so its opening balances can't be taken back.");
  return [
    await mustBeUntouched(db, used, orgId, line.pool_id, entry.id, entry.sourceId),
    db
      .prepare(
        `INSERT INTO pool_unit_transactions (org_id, id, pool_id, shareholder_id, delta_units, kind, effective_date, source_id, created_at)
         SELECT org_id, lower(hex(randomblob(16))), pool_id, shareholder_id, -delta_units, 'adjust', ?3, ?4, ?5 FROM pool_unit_transactions WHERE org_id = ?1 AND source_id = ?2`,
      )
      .bind(orgId, entry.sourceId, reversal.date, reversal.id, Date.now()),
  ];
}
