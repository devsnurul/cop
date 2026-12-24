import { env } from "cloudflare:workers";
import { afterAll, beforeAll, expect, it } from "vitest";
import { testEnv } from "./client";
import { day, openFund } from "./fund";
import type { Person } from "./organization";

// Cloudflare limits the rows a whole platform may read in a day, so every page must read only what it shows.
const [PEOPLE, MONTHS] = [1000, 24];
let read = 0;
const count = <T>(result: D1Result<T>) => { read += result.meta.rows_read; return result; };
type Counted = D1PreparedStatement & { inner: D1PreparedStatement };
const wrap = (inner: D1PreparedStatement): Counted => ({
  inner,
  // Sign-in uses this one. It gives no count, and reads a few rows.
  raw: (options: { columnNames: true }) => inner.raw(options),
  bind: (...values: unknown[]) => wrap(inner.bind(...values)),
  all: async () => count(await inner.all()),
  run: async () => count(await inner.run()),
  first: async () => count(await inner.all()).results[0] ?? null,
}) as unknown as Counted;
const counting = {
  prepare: (sql: string) => wrap(env.DB.prepare(sql)),
  batch: async (statements: Counted[]) => (await env.DB.batch(statements.map((s) => s.inner))).map(count),
} as unknown as D1Database;

let f: Awaited<ReturnType<typeof openFund>>;
let member: Person & { membershipId: string };
let person: string;
const months = Array.from({ length: MONTHS }, (_, i) => {
  const [year = 0, month = 0] = day().split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 - i, 1)).toISOString().slice(0, 7);
});
const rows: Record<string, number> = {};
async function measure(name: string, act: () => Promise<{ status: number }>) {
  testEnv.DB = counting;
  read = 0;
  try { expect((await act()).status, name).toBe(200); } finally { testEnv.DB = env.DB; }
  return (rows[name] = read);
}

beforeAll(async () => {
  f = await openFund();
  member = await f.o.join("club_member");
  const { org } = f.o;
  await env.DB.prepare("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2) INSERT INTO people (org_id, id, member_no, name, joined_on, membership_id, created_at) SELECT ?1, 'p' || i, i, 'Person ' || i, '2024-01-01', CASE i WHEN 7 THEN ?3 END, 0 FROM n").bind(org, PEOPLE, member.membershipId).run();
  person = "p7";
  await env.DB.prepare("INSERT INTO fee_plans (org_id, id, name, amount, period, created_at) VALUES (?, 'f', 'Monthly', 500, 'monthly', 0)").bind(org).run();
  // This month is open for everybody. Every earlier month was paid.
  for (const [i, month] of months.entries()) {
    const fees = env.DB.prepare("INSERT INTO dues (org_id, id, plan_id, person_id, period_start, due_on, amount, owed, created_by, created_at) SELECT org_id, id || ?2, 'f', id, ?2 || '-01', ?2 || '-01', 500, 500, (SELECT id FROM users LIMIT 1), 0 FROM people WHERE org_id = ?1").bind(org, month);
    await env.DB.batch(i === 0 ? [fees] : [
      fees,
      env.DB.prepare("INSERT INTO club_money (org_id, id, kind, account_id, person_id, amount, date, method, reference, description, created_at) SELECT org_id, id || ?2, 'fees', (SELECT account_id FROM account_mappings WHERE org_id = ?1 AND event_key = 'membership_fees'), id, 500, ?2 || '-05', 'cash', id || ?2, 'Fee', 0 FROM people WHERE org_id = ?1").bind(org, month),
      env.DB.prepare("INSERT INTO due_payments (org_id, money_id, due_id, amount) SELECT org_id, id || ?2, id || ?2, 500 FROM people WHERE org_id = ?1").bind(org, month),
    ]);
  }
}, 300_000);
afterAll(() => { console.log(JSON.stringify(rows)); });

it("reads only what a page shows, with 1,000 people and 24 months", async () => {
  const get = (by: Person, path: string) => () => by.client.get(f.o.root + path);
  const thisYear = PEOPLE * months.slice(1).filter((m) => m.startsWith(day().slice(0, 4))).length;
  expect(await measure("summary", get(f.approver, "/club-money/summary"))).toBeLessThan(PEOPLE * 3 + thisYear + 200);
  expect(await measure("unpaid, first page", get(f.approver, "/dues"))).toBeLessThan(1000);
  expect(await measure("all fees, first page", get(f.approver, "/dues?status=all"))).toBeLessThan(1000);
  expect(await measure("own unpaid fees", get(member, "/dues"))).toBeLessThan(200);
  expect(await measure("own fees, all", get(member, "/dues?status=all"))).toBeLessThan(200);
  expect(await measure("one person's unpaid fees, by staff", get(f.approver, `/dues?personId=${person}`))).toBeLessThan(200);
  expect(await measure("people, by staff", get(f.approver, "/people"))).toBeLessThan(3 * PEOPLE);
  expect(await measure("own person", get(member, "/people"))).toBeLessThan(100);
  expect(await measure("one person's page", get(f.approver, `/people/${person}`))).toBeLessThan(200);
  expect(await measure("club money, first page", get(f.approver, "/club-money"))).toBeLessThan(1000);
  expect(await measure("add a person to a full register, refused", async () => ({ status: (await f.send(f.asker, "/people", { name: "One more", joinedOn: "2026-01-01" })).status === 409 ? 200 : 0 }))).toBeLessThan(5 * PEOPLE);
  const next = `${String(Number(day().slice(0, 4)) + 1)}-01-01`;
  expect(await measure("charge 1,000 people", () => f.send(f.asker, "/dues/charge", { planId: "f", periodStart: next, dueOn: next, who: { kind: "everyone" } }))).toBeLessThan(20 * PEOPLE);
  expect(await measure("summary, with 2,000 open fees", get(f.approver, "/club-money/summary"))).toBeLessThan(PEOPLE * 5 + thisYear + 200);
}, 120_000);
