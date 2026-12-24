import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { findProblems } from "../src/platform/integrity";
import { all } from "./client";
import { day, openFund, taka } from "./fund";
import type { Person, Row } from "./organization";

let f: Awaited<ReturnType<typeof openFund>>;
let plan: string;
let reference = 0;
const month = `${day().slice(0, 7)}-01`;
const add = async (name: string, more: object = {}) => String((await f.send(f.asker, "/people", { name, joinedOn: "2026-01-05", ...more })).data.id);
const newPlan = async (more: object = {}) => String((await f.send(f.asker, "/fee-plans", { name: "Monthly fee", amount: taka(500), period: "monthly", ...more })).data.id);
const charge = (more: object = {}) => f.send(f.asker, "/dues/charge", { planId: plan, periodStart: month, dueOn: day(-1), who: { kind: "everyone" }, ...more });
const dues = (by: Person = f.approver, query = "status=all") => f.o.list(by, `/dues?${query}`);
const dueOf = async (personId: string) => (await dues(f.approver, `status=all&personId=${personId}`))[0] as Row;
const payment = (personId: string, dueId: unknown, amount: string, more: object = {}) => ({ personId, receivedOn: day(), method: "bank_transfer", reference: `CLUB-${++reference}`, lines: [{ dueId, amount }], ...more });
const pay = (...args: Parameters<typeof payment>) => f.send(f.asker, "/dues/payments", payment(...args));
const approve = (asked: { data: Row }, by = f.approver) => f.o.decide(by, asked.data.id);
const account = async (code: string) => String((await f.o.list(f.approver, "/accounting/accounts")).find((a) => a.code === code)?.id);
const other = async (code: string, more: object = {}) => ({ kind: "income", accountId: await account(code), amount: taka(300), date: day(), method: "cash", reference: `CLUB-${++reference}`, description: "Sponsor of the match", ...more });
async function balances(): Promise<Record<string, unknown>> {
  const { accounts } = (await f.approver.client.get(`${f.o.root}/accounting/trial-balance?date=${day()}`)).data as unknown as { accounts: Row[] };
  return Object.fromEntries(accounts.filter((a) => a.debit !== "0" || a.credit !== "0").map((a) => [a.code, a.debit === "0" ? `-${String(a.credit)}` : a.debit])) as Record<string, unknown>;
}

beforeEach(async () => {
  f = await openFund();
  plan = await newPlan();
});

describe("charging", () => {
  it("skips repeats and people who are not active, and checks the period", async () => {
    const [rahim, karim] = [await add("Rahim", { category: "Junior" }), await add("Karim")];
    expect((await charge({ who: { kind: "category", category: "Junior" } })).data).toEqual({ created: 1, skipped: 0 });
    expect((await charge()).data).toEqual({ created: 1, skipped: 1 });
    expect((await charge()).data).toEqual({ created: 0, skipped: 2 });
    await f.asker.client.call("PUT", `${f.o.root}/people/${karim}`, { name: "Karim", memberNo: "2", joinedOn: "2026-01-05", status: "paused" });
    const next = "2027-02-01";
    expect((await charge({ periodStart: next, who: { kind: "people", personIds: [rahim, karim, rahim] } })).data).toEqual({ created: 1, skipped: 1 });
    expect((await charge({ periodStart: "2027-02-02" })).code).toBe("WRONG_PERIOD");
    expect((await charge({ who: { kind: "people", personIds: ["x"] } })).code).toBe("UNKNOWN_PERSON");

    plan = await newPlan({ name: "Admission", period: "once" });
    expect((await charge({ periodStart: day() })).data).toEqual({ created: 1, skipped: 0 });
    expect((await charge({ periodStart: day(-3) })).data).toEqual({ created: 0, skipped: 1 });

    const changed = { name: "Admission", amount: taka(900), period: "once", active: false };
    expect((await f.asker.client.call("PUT", `${f.o.root}/fee-plans/${plan}`, changed)).status).toBe(200);
    expect(await f.o.list(f.approver, "/fee-plans")).toMatchObject([{ name: "Monthly fee", active: true }, { name: "Admission", amount: taka(900), active: false }]);
    expect((await charge()).code).toBe("PLAN_NOT_ACTIVE");
    expect((await f.send(f.asker, "/fee-plans", { ...changed, name: "Monthly fee" })).text).toContain("Another fee uses this name.");
  });

  it("pages through unpaid fees oldest first and all fees newest first, without a gap or a repeat", async () => {
    await f.send(f.asker, "/people/import", { people: Array.from({ length: 60 }, (_, i) => ({ name: `Player ${i}`, joinedOn: "2026-01-05" })) });
    // Charged in mixed order. Two of the four charges share a due date, and that date crosses the end of the second page.
    for (const [periodStart, dueOn] of [["2026-03-01", "2026-03-10"], ["2026-01-01", "2026-01-10"], ["2026-04-01", "2026-03-10"], ["2026-02-01", "2026-02-10"]]) {
      expect((await charge({ periodStart, dueOn })).data).toEqual({ created: 60, skipped: 0 });
    }
    const sorted = (await all("SELECT id FROM dues WHERE org_id = ? ORDER BY due_on, id", f.o.org)).map((d) => d.id);
    for (const [status, expected] of [["unpaid", sorted], ["all", [...sorted].reverse()]] as const) {
      const seen: unknown[] = [];
      const sizes: number[] = [];
      for (let cursor: string | null = ""; cursor !== null; ) {
        const { text } = await f.approver.client.get(`${f.o.root}/dues?status=${status}${cursor && `&cursor=${cursor}`}`);
        const page = JSON.parse(text) as { data: Row[]; meta: { nextCursor: string | null } };
        seen.push(...page.data.map((d) => d.id));
        sizes.push(page.data.length);
        cursor = page.meta.nextCursor;
      }
      expect(sizes).toEqual([100, 100, 40]);
      expect(seen).toEqual(expected);
    }
  });
});

describe("paying fees", () => {
  it("reaches the books only after approval, in parts, by cash or bank", async () => {
    const rahim = await add("Rahim");
    await charge();
    const due = await dueOf(rahim);
    expect(due).toMatchObject({ status: "overdue", outstanding: taka(500), planName: "Monthly fee", memberNo: "1" });
    const asked = await pay(rahim, due.id, taka(200), { method: "cash" });
    expect(await balances()).toEqual({});
    expect((await approve(asked, f.asker)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    expect((await approve(asked)).data.status).toBe("approved");
    expect(await dueOf(rahim)).toMatchObject({ paid: taka(200), outstanding: taka(300), status: "overdue" });
    expect((await pay(rahim, due.id, taka(301))).code).toBe("TOO_MUCH");
    await approve(await pay(rahim, due.id, taka(300)));
    expect(await dueOf(rahim)).toMatchObject({ outstanding: "0", status: "paid" });
    expect(await dues(f.approver, "status=unpaid")).toEqual([]);
    expect(await balances()).toEqual({ 1000: taka(200), 1010: taka(300), 4200: `-${taka(500)}` });
    expect(await f.o.list(f.approver, "/club-money")).toHaveLength(2);
    expect((await f.approver.client.get(`${f.o.root}/people/${rahim}`)).data.outstanding).toBe("0");
  });

  it("refuses the second of two payments for the same fee, and a reference that was used", async () => {
    const [rahim, karim] = [await add("Rahim"), await add("Karim")];
    await charge();
    const [one, two] = [await dueOf(rahim), await dueOf(karim)];
    const [first, second] = [await pay(rahim, one.id, taka(500)), await pay(rahim, one.id, taka(500))];
    const same = { reference: "TRX-9" };
    const [third, fourth] = [await pay(karim, two.id, taka(100), same), await pay(karim, two.id, taka(100), { reference: "trx-9" })];
    expect((await approve(first)).data.status).toBe("approved");
    const refused = await approve(second);
    expect(refused).toMatchObject({ status: 409, code: "RULE_BROKEN" });
    expect(refused.text).toContain("more than what is still owed");
    expect((await approve(third)).data.status).toBe("approved");
    expect((await approve(fourth)).text).toContain("reference was already recorded");
    expect((await pay(karim, two.id, taka(100), same)).code).toBe("ALREADY_RECORDED");
    expect(await balances()).toEqual({ 1010: taka(600), 4200: `-${taka(600)}` });
  });

  it("refuses other people's fees, future dates and dates without a period", async () => {
    const [rahim, karim] = [await add("Rahim"), await add("Karim")];
    await charge();
    const due = await dueOf(rahim);
    expect((await pay(karim, due.id, taka(500))).code).toBe("UNKNOWN_FEE");
    expect((await pay(rahim, due.id, taka(500), { receivedOn: day(1) })).code).toBe("FUTURE_DATE");
    expect((await pay(rahim, due.id, taka(500), { receivedOn: "2019-01-01" })).code).toBe("NO_PERIOD");
  });

  it("shows members their own fees only, and never lets them approve their own", async () => {
    const [member, manager] = [await f.o.join("club_member"), await f.o.join("finance_manager")];
    const [rahim, karim, boss] = [await add("Rahim", { membershipId: member.membershipId }), await add("Karim"), await add("Boss", { membershipId: manager.membershipId })];
    await charge();
    expect(await dues(member)).toMatchObject([{ personId: rahim }]);
    expect(await dues(member, `status=all&personId=${karim}`)).toEqual([]);
    expect((await member.client.get(`${f.o.root}/people/${rahim}`)).data.outstanding).toBe(taka(500));
    for (const path of ["/club-money", "/club-money/summary"]) expect((await member.client.get(f.o.root + path)).status).toBe(403);
    expect((await member.client.post(`${f.o.root}/dues/payments`, payment(rahim, (await dueOf(rahim)).id, taka(500)))).status).toBe(403);

    const due = await dueOf(boss);
    const [asked, waiver] = [await pay(boss, due.id, taka(500)), await f.send(f.asker, `/dues/${String(due.id)}/waive`, { reason: "Volunteer" })];
    expect([(await approve(asked, manager)).code, (await approve(waiver, manager)).code]).toEqual(["OWN_RECORD", "OWN_RECORD"]);

    // A new link while a request waits would hide that it is about the approver.
    const late = await pay(karim, (await dueOf(karim)).id, taka(500));
    const link = () => f.asker.client.call("PUT", `${f.o.root}/people/${karim}`, { name: "Karim", memberNo: "2", joinedOn: "2026-01-05", status: "active", membershipId: ownerLink });
    const ownerLink = String((await f.o.list(f.approver, "/memberships")).find((m) => m.email === f.approver.email)?.id);
    expect((await link()).code).toBe("REQUESTS_WAITING");
    expect((await approve(late)).data.status).toBe("approved");
    expect((await link()).status).toBe(200);
  });
});

describe("waiving", () => {
  it("closes what is left once, and stops a payment that was waiting", async () => {
    const rahim = await add("Rahim");
    await charge();
    const due = await dueOf(rahim);
    const waive = () => f.send(f.asker, `/dues/${String(due.id)}/waive`, { reason: "Family hardship" });
    const [early, late] = [await waive(), await waive()];
    await approve(await pay(rahim, due.id, taka(100)));
    // The approver saw 500, but 400 is owed now.
    expect((await approve(early)).code).toBe("FEE_CHANGED");
    const [now, again, waiting] = [await waive(), await waive(), await pay(rahim, due.id, taka(400))];
    expect((await approve(now)).data.status).toBe("approved");
    expect(await dueOf(rahim)).toMatchObject({ status: "waived", paid: taka(100), outstanding: "0" });
    expect((await approve(again)).code).toBe("ALREADY_WAIVED");
    expect((await approve(late)).code).toBe("ALREADY_WAIVED");
    expect((await approve(waiting)).text).toContain("was waived");
    expect((await waive()).code).toBe("ALREADY_WAIVED");
    expect(await balances()).toEqual({ 1010: taka(100), 4200: `-${taka(100)}` });
    expect((await f.send(f.asker, "/dues/x/waive", { reason: "Nothing" })).status).toBe(404);
  });
});

describe("reversing", () => {
  it("makes the fee unpaid, returns the balance, frees the reference, and works once", async () => {
    const rahim = await add("Rahim");
    await charge();
    const due = await dueOf(rahim);
    await approve(await pay(rahim, due.id, taka(500), { reference: "TRX-1" }));
    const [record] = await f.o.list(f.approver, "/club-money");
    expect(record).toMatchObject({ kind: "fees", personName: "Rahim", accountName: "Membership fees", amount: taka(500), reversed: false });
    const reverse = (date = day()) => f.send(f.asker, `/club-money/${String(record?.id)}/reverse`, { date, reason: "Wrong person" });
    expect((await reverse(day(-1))).code).toBe("TOO_EARLY");
    const [first, second] = [await reverse(), await reverse()];
    expect((await approve(first)).data.status).toBe("approved");
    expect((await approve(second)).code).toBe("ALREADY_REVERSED");
    expect((await reverse()).code).toBe("ALREADY_REVERSED");
    expect(await dueOf(rahim)).toMatchObject({ paid: "0", outstanding: taka(500), status: "overdue" });
    expect(await balances()).toEqual({});
    expect(await f.o.list(f.approver, "/club-money")).toMatchObject([{ reversed: true }]);
    expect((await approve(await pay(rahim, due.id, taka(500), { reference: "TRX-1" }))).data.status).toBe("approved");
    expect(await findProblems(env.DB)).toEqual([]);
  });

  it("can't happen behind the record's back in the journal", async () => {
    await approve(await f.send(f.asker, "/club-money", await other("4300")));
    const [entry] = await f.entries();
    expect(entry?.sourceType).toBe("club_money");
    expect((await f.send(f.asker, `/accounting/entries/${String(entry?.id)}/reverse`, { date: day(), reason: "By hand" })).code).toBe("NOT_MANUAL");
    const lines = [{ accountId: await account("1010"), debit: "100" }, { accountId: await account("4200"), credit: "100" }];
    expect((await f.send(f.asker, "/accounting/entries", { date: day(), description: "By hand", lines })).code).toBe("CONTROL_ACCOUNT");
  });
});

describe("other money", () => {
  it("posts income and spending to the chosen account, and sums the year", async () => {
    const rahim = await add("Rahim");
    await charge();
    await approve(await pay(rahim, (await dueOf(rahim)).id, taka(200)));
    await approve(await f.send(f.asker, "/club-money", await other("4300")));
    await approve(await f.send(f.asker, "/club-money", await other("5300", { kind: "spending", amount: taka(50), method: "bank_transfer" })));
    expect(await balances()).toEqual({ 1000: taka(300), 1010: taka(150), 4200: `-${taka(200)}`, 4300: `-${taka(300)}`, 5300: taka(50) });
    const { months, ...rest } = (await f.approver.client.get(`${f.o.root}/club-money/summary`)).data as unknown as { months: Row[] };
    expect(rest).toEqual({ activePeople: 1, fees: taka(200), income: taka(300), spending: taka(50), unpaid: taka(300), overdue: taka(300), peopleOverdue: 1 });
    expect(months).toHaveLength(Number(day().slice(5, 7)));
    expect(months.at(-1)).toEqual({ month: day().slice(0, 7), in: taka(500), out: taka(50) });
  });

  it("refuses wrong accounts, unknown events, future dates and used references", async () => {
    const send = async (code: string, more: object = {}) => (await f.send(f.asker, "/club-money", await other(code, more))).code;
    expect(await send("4200")).toBe("CONTROL_ACCOUNT");
    expect([await send("5300"), await send("4300", { kind: "spending" }), await send("1010")]).toEqual(["WRONG_ACCOUNT", "WRONG_ACCOUNT", "WRONG_ACCOUNT"]);
    expect(await send("4300", { accountId: "x" })).toBe("UNKNOWN_ACCOUNT");
    expect(await send("4300", { eventId: "x" })).toBe("UNKNOWN_EVENT");
    expect(await send("4300", { date: day(1) })).toBe("FUTURE_DATE");
    await approve(await f.send(f.asker, "/club-money", await other("4300", { reference: "R-1" })));
    expect(await send("4300", { reference: "r-1" })).toBe("ALREADY_RECORDED");
  });
});

it("keeps organizations apart", async () => {
  const theirs = await openFund();
  const rahim = await add("Rahim");
  await charge();
  const due = await dueOf(rahim);
  await approve(await pay(rahim, due.id, taka(500)));
  const [record] = await f.o.list(f.approver, "/club-money");
  const attack = (path: string, body: object) => theirs.send(theirs.asker, path, body);
  expect([await theirs.o.list(theirs.approver, "/dues?status=all"), await theirs.o.list(theirs.approver, "/club-money"), await theirs.o.list(theirs.approver, "/fee-plans")]).toEqual([[], [], []]);
  expect((await attack("/dues/payments", payment(rahim, due.id, "100"))).status).toBe(404);
  expect((await attack(`/dues/${String(due.id)}/waive`, { reason: "Not mine" })).status).toBe(404);
  expect((await attack(`/club-money/${String(record?.id)}/reverse`, { date: day(), reason: "Not mine" })).status).toBe(404);
  expect((await attack("/dues/charge", { planId: plan, periodStart: month, dueOn: day(), who: { kind: "everyone" } })).code).toBe("UNKNOWN_PLAN");
  expect((await attack("/club-money", await other("4300"))).code).toBe("UNKNOWN_ACCOUNT");
  expect((await theirs.approver.client.get(`${f.o.root}/dues`)).status).toBe(404);
});

it("the daily check is clean, then finds a payment that was tampered with", async () => {
  const rahim = await add("Rahim");
  await charge();
  await approve(await pay(rahim, (await dueOf(rahim)).id, taka(500)));
  expect(await findProblems(env.DB)).toEqual([]);
  for (const { name } of await all("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'club_money'")) await env.DB.exec(`DROP TRIGGER ${String(name)}`);
  await env.DB.prepare("UPDATE club_money SET amount = amount + 1 WHERE org_id = ?").bind(f.o.org).run();
  expect(await findProblems(env.DB)).toEqual([
    { problem: "Membership fees differ from the ledger", orgIds: [f.o.org] },
    { problem: "A fee payment differs from the fees it paid", orgIds: [f.o.org] },
  ]);
});
