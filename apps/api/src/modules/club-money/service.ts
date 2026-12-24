import type { chargeSchema, clubSummarySchema, ClubMoney, Due, dueQuerySchema, FeePlan, feePlanInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { today } from "../../platform/dates";
import { AppError } from "../../platform/errors";
import type { Access } from "../authorization/access";
import { checker, limitedTo, PAID, WAIVED } from "../people/service";

const PAGE = 100;
/** Pages for lists sorted by a date and then the ID. Without a cursor, a list that is newest first starts after every date. */
const pageStart = (cursor: string | undefined, oldestFirst = false) => {
  const [date = "", id = ""] = (cursor ?? (oldestFirst ? "" : "9999-99")).split(".");
  return [date, id] as const;
};
const toPage = <T extends { id: string }>(rows: T[], date: (row: T) => string) => {
  const items = rows.slice(0, PAGE);
  const last = rows.length > PAGE ? items.at(-1) : undefined;
  return { items, nextCursor: last ? `${date(last)}.${last.id}` : null };
};

export async function listPlans(db: D1Database, orgId: string): Promise<FeePlan[]> {
  const { results } = await db
    .prepare("SELECT id, name, CAST(amount AS TEXT) AS amount, period, active FROM fee_plans WHERE org_id = ? ORDER BY active DESC, name")
    .bind(orgId)
    .all<Omit<FeePlan, "active"> & { active: number }>();
  return results.map((p) => ({ ...p, active: p.active === 1 }));
}
export async function addPlan(db: D1Database, ctx: AuditContext, access: Access, input: z.output<typeof feePlanInputSchema>) {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO fee_plans (org_id, id, name, amount, period, active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(access.orgId, id, input.name, Number(input.amount), input.period, Number(input.active), Date.now()),
    auditInsert(db, ctx, { action: "fee_plan.created", actorId: access.userId, orgId: access.orgId, resourceType: "fee_plan", resourceId: id, metadata: input }),
  ]);
  return { id };
}
/** Fees that were already charged keep their amount. */
export async function updatePlan(db: D1Database, ctx: AuditContext, access: Access, id: string, input: z.output<typeof feePlanInputSchema>) {
  const before = (await listPlans(db, access.orgId)).find((p) => p.id === id);
  if (!before) throw new AppError(404, "NOT_FOUND", "Not found.");
  await db.batch([
    db.prepare("UPDATE fee_plans SET name = ?, amount = ?, period = ?, active = ? WHERE org_id = ? AND id = ?").bind(input.name, Number(input.amount), input.period, Number(input.active), access.orgId, id),
    auditInsert(db, ctx, { action: "fee_plan.updated", actorId: access.userId, orgId: access.orgId, resourceType: "fee_plan", resourceId: id, metadata: { before, after: input } }),
  ]);
}

const FIRST_DAY = { once: /./, monthly: /-01$/, quarterly: /-(01|04|07|10)-01$/, yearly: /-01-01$/ };

export async function charge(db: D1Database, ctx: AuditContext, access: Access, { planId, periodStart, dueOn, who }: z.output<typeof chargeSchema>) {
  const { orgId } = access;
  const plan = (await listPlans(db, orgId)).find((p) => p.id === planId);
  if (!plan) throw new AppError(422, "UNKNOWN_PLAN", "This fee does not exist.");
  if (!plan.active) throw new AppError(409, "PLAN_NOT_ACTIVE", "This fee is no longer used.");
  if (!FIRST_DAY[plan.period].test(periodStart)) {
    throw new AppError(422, "WRONG_PERIOD", "Choose the first day of the period.", { periodStart: ["Choose the first day of the month, quarter or year."] });
  }
  const category = who.kind === "category" ? who.category : null;
  const ids = who.kind === "people" ? [...new Set(who.personIds)] : null;
  const list = ids && JSON.stringify(ids);
  if (ids) {
    const known = await db.prepare("SELECT COUNT(*) AS n FROM people WHERE org_id = ? AND id IN (SELECT value FROM json_each(?))").bind(orgId, list).first<{ n: number }>();
    if (known?.n !== ids.length) throw new AppError(422, "UNKNOWN_PERSON", "One of these people does not exist.");
  }
  const chosen = "p.org_id = ?1 AND p.status = 'active' AND (?2 IS NULL OR p.category = ?2) AND (?3 IS NULL OR p.id IN (SELECT value FROM json_each(?3)))";
  const [added, active] = await db.batch<{ n: number }>([
    db
      .prepare(
        `INSERT INTO dues (org_id, id, plan_id, person_id, period_start, due_on, amount, created_by, created_at)
         SELECT ?1, lower(hex(randomblob(16))), f.id, p.id, ?5, ?6, f.amount, ?7, ?8 FROM people p JOIN fee_plans f ON f.org_id = p.org_id AND f.id = ?4
         WHERE ${chosen} AND NOT EXISTS (SELECT 1 FROM dues d WHERE d.org_id = ?1 AND d.plan_id = f.id AND d.person_id = p.id AND (f.period = 'once' OR d.period_start = ?5))`,
      )
      .bind(orgId, category, list, planId, periodStart, dueOn, access.userId, Date.now()),
    db.prepare(`SELECT COUNT(*) AS n FROM people p WHERE ${chosen}`).bind(orgId, category, list),
    auditInsert(db, ctx, { action: "fees.charged", actorId: access.userId, orgId, resourceType: "fee_plan", resourceId: planId, metadata: { periodStart, dueOn, who: who.kind } }),
  ]);
  const created = added?.meta.changes ?? 0;
  // People who were named but are not active count as skipped, so the person asking notices.
  return { created, skipped: (ids?.length ?? active?.results[0]?.n ?? 0) - created };
}

/** Unpaid fees come oldest first, because those are paid first. The full history comes newest first. */
export async function listDues(db: D1Database, access: Access, query: z.output<typeof dueQuerySchema>) {
  const now = today(access.timezone);
  const oldestFirst = query.status === "unpaid";
  const [after, order] = oldestFirst ? [">", "ASC"] : ["<", "DESC"];
  const { results } = await db
    .prepare(
      `SELECT d.id, f.name AS planName, d.person_id AS personId, p.name AS personName, p.member_no AS memberNo, m.user_id, d.period_start AS periodStart, d.due_on AS dueOn,
              CAST(d.amount AS TEXT) AS amount, CAST(${PAID} AS TEXT) AS paid, ${WAIVED} AS waived
       FROM dues d JOIN people p ON p.org_id = d.org_id AND p.id = d.person_id JOIN fee_plans f ON f.org_id = d.org_id AND f.id = d.plan_id
       LEFT JOIN memberships m ON m.org_id = p.org_id AND m.id = p.membership_id
       WHERE d.org_id = ?1 AND (d.due_on, d.id) ${after} (?2, ?3) AND (?4 IS NULL OR m.user_id = ?4) AND (?5 IS NULL OR d.person_id = ?5)
         AND (?6 = 'all' OR (NOT ${WAIVED} AND ${PAID} < d.amount))
       ORDER BY d.due_on ${order}, d.id ${order} LIMIT ?7`,
    )
    .bind(access.orgId, ...pageStart(query.cursor, oldestFirst), limitedTo(access, "club_money.read"), query.personId ?? null, query.status, PAGE + 1)
    .all<Omit<Due, "outstanding" | "status"> & { user_id: string | null; waived: number }>();
  const { items, nextCursor } = toPage(results, (d) => d.dueOn);
  const visible = checker(access, "club_money.read");
  return {
    nextCursor,
    items: items.filter((d) => visible({ id: d.personId, user_id: d.user_id })).map(({ user_id: _user, waived, ...d }): Due => {
      const outstanding = waived ? 0n : BigInt(d.amount) - BigInt(d.paid);
      return { ...d, outstanding: outstanding.toString(), status: waived ? "waived" : outstanding === 0n ? "paid" : d.dueOn < now ? "overdue" : "open" };
    }),
  };
}

export async function listMoney(db: D1Database, orgId: string, cursor: string | undefined) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.kind, a.name AS accountName, p.name AS personName, c.event_id AS eventId, e.title AS eventTitle, CAST(c.amount AS TEXT) AS amount, c.date, c.method, c.reference, c.description,
              EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = c.org_id AND r.money_id = c.id) AS reversed
       FROM club_money c JOIN accounts a ON a.org_id = c.org_id AND a.id = c.account_id
       LEFT JOIN people p ON p.org_id = c.org_id AND p.id = c.person_id LEFT JOIN events e ON e.org_id = c.org_id AND e.id = c.event_id
       WHERE c.org_id = ? AND (c.date, c.id) < (?, ?) ORDER BY c.date DESC, c.id DESC LIMIT ?`,
    )
    .bind(orgId, ...pageStart(cursor), PAGE + 1)
    .all<Omit<ClubMoney, "reversed"> & { reversed: number }>();
  const { items, nextCursor } = toPage(results, (m) => m.date);
  return { nextCursor, items: items.map((m): ClubMoney => ({ ...m, reversed: m.reversed === 1 })) };
}

export async function summary(db: D1Database, access: Access): Promise<z.infer<typeof clubSummarySchema>> {
  const now = today(access.timezone);
  const year = now.slice(0, 4);
  const [money, owed] = await db.batch([
    db
      .prepare(
        `SELECT kind, substr(date, 1, 7) AS month, CAST(SUM(amount) AS TEXT) AS amount FROM club_money c
         WHERE org_id = ?1 AND date BETWEEN ?2 || '-01-01' AND ?2 || '-12-31' AND NOT EXISTS (SELECT 1 FROM club_money_reversals r WHERE r.org_id = c.org_id AND r.money_id = c.id)
         GROUP BY kind, month`,
      )
      .bind(access.orgId, year),
    db
      .prepare(
        `SELECT (SELECT COUNT(*) FROM people WHERE org_id = ?1 AND status = 'active') AS activePeople, CAST(COALESCE(SUM(owed), 0) AS TEXT) AS unpaid,
                CAST(COALESCE(SUM(owed) FILTER (WHERE due_on < ?2), 0) AS TEXT) AS overdue, COUNT(DISTINCT person_id) FILTER (WHERE due_on < ?2) AS peopleOverdue
         FROM (SELECT d.person_id, d.due_on, d.amount - ${PAID} AS owed FROM dues d WHERE d.org_id = ?1 AND NOT ${WAIVED}) WHERE owed > 0`,
      )
      .bind(access.orgId, now),
  ]);
  const rows = money?.results as { kind: ClubMoney["kind"]; month: string; amount: string }[];
  const add = (test: (row: (typeof rows)[number]) => boolean) => rows.filter(test).reduce((sum, r) => sum + BigInt(r.amount), 0n).toString();
  return {
    ...(owed?.results[0] as { activePeople: number; unpaid: string; overdue: string; peopleOverdue: number }),
    fees: add((r) => r.kind === "fees"), income: add((r) => r.kind === "income"), spending: add((r) => r.kind === "spending"),
    months: Array.from({ length: Number(now.slice(5, 7)) }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`).map((month) => ({
      month, in: add((r) => r.month === month && r.kind !== "spending"), out: add((r) => r.month === month && r.kind === "spending"),
    })),
  };
}
