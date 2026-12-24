import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import rules from "../../../design-checks/ledger.sql?raw";
import { formatTaka, parseTaka } from "@cop/contracts";
import { all, withMfa } from "./client";
import { openOrganization, type Person, type Row } from "./organization";

type Account = { id: string; code: string };
let owner: Person;
let accountant: Person & { membershipId: string };
let o: Awaited<ReturnType<typeof openOrganization>>;
let accounts: Account[];
const path = (p: string) => `${o.root}/accounting${p}`;
const account = (code: string) => String(accounts.find((a) => a.code === code)?.id);
const entry = (amount: string, date = "2026-08-10", debit = "1010", credit = "4900") => ({
  date, description: "Test entry", lines: [{ accountId: account(debit), debit: amount }, { accountId: account(credit), credit: amount }],
});
const ask = (body: object, key: string = crypto.randomUUID()) => accountant.client.call("POST", path("/entries"), body, { "idempotency-key": key });
const post = async (body: object) => {
  const { data } = await ask(body);
  return o.decide(owner, data.id);
};
const entries = () => o.list(owner, "/accounting/entries");
const balance = async () => (await owner.client.get(path("/trial-balance?date=2027-06-30"))).data as unknown as { totalDebit: string; totalCredit: string; accounts: Row[] };

beforeEach(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
  accountant = await o.join("accountant");
  await owner.client.post(path("/setup"), { startDate: "2026-07-01", endDate: "2026-12-31" });
  accounts = (await o.list(owner, "/accounting/accounts")) as unknown as Account[];
});

it("writes taka exactly", () => {
  expect(["1,234.5", "0.07", "12", "1.234", "-5", "1e3", ""].map(parseTaka)).toEqual(["123450", "7", "1200", null, null, null, null]);
  expect(["123450", "7", "-1234567890", "999999999999999"].map(formatTaka)).toEqual(["1,234.50", "0.07", "-1,23,45,678.90", "99,99,99,99,99,999.99"]);
});

it("runs exactly the triggers that design-checks tests", async () => {
  const flat = (sql: string) => sql.replaceAll(/^\s*--.*$/gm, "").replaceAll(/\s+/g, " ").replace(/;$/, "").trim();
  const installed = new Map((await all("SELECT name, sql FROM sqlite_master WHERE type = 'trigger'")).map((t) => [String(t.name), flat(String(t.sql))]));
  const expected = [...rules.matchAll(/CREATE TRIGGER (\w+)[\s\S]*?END;/g)].filter(([, name]) => !/^(decisions_|requests_)/.test(name ?? ""));
  expect(expected.length).toBe(29);
  for (const [sql, name] of expected) expect(installed.get(name ?? "")).toBe(flat(sql));
});

describe("entries", () => {
  it("post only after someone else approves", async () => {
    const { data } = await ask(entry("150050"));
    expect(await entries()).toHaveLength(0);
    expect((await o.decide(accountant, data.id)).status).toBe(403);
    expect((await o.decide(owner, data.id)).data.status).toBe("approved");
    expect(await entries()).toMatchObject([{ entryNo: 1, date: "2026-08-10", lines: [{ accountCode: "1010", debit: "150050" }, { accountCode: "4900", credit: "150050" }] }]);
    const own = await owner.client.post(path("/entries"), entry("100"));
    expect((await o.decide(owner, own.data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
  });

  it("refuse the same entry again, while it waits and once it is posted, until it is reversed", async () => {
    const first = await ask(entry("100"));
    expect((await ask({ ...entry("100"), description: "TEST entry" })).code).toBe("ALREADY_WAITING");
    await o.decide(owner, first.data.id);
    expect((await ask(entry("100"))).code).toBe("ALREADY_RECORDED");
    for (const other of [entry("101"), entry("100", "2026-08-11"), { ...entry("100"), description: "Another" }]) expect((await ask(other)).status).toBe(200);
    const [posted] = await entries();
    const reversal = await accountant.client.post(path(`/entries/${String(posted?.id)}/reverse`), { date: "2026-08-12", reason: "Wrong account" });
    await o.decide(owner, reversal.data.id);
    expect((await ask(entry("100"))).status).toBe(200);
  });

  it("refuse anything unbalanced, unknown, inexact or controlled", async () => {
    const [debit, credit] = entry("100").lines;
    const bad = async (lines: object[]) => (await ask({ ...entry("100"), lines })).code;
    expect(await bad([{ ...debit, debit: "101" }, credit as object])).toBe("INVALID_INPUT");
    expect(await bad([{ ...debit, debit: "10.5" }, credit as object])).toBe("INVALID_INPUT");
    expect(await bad([{ ...debit, debit: "9999999999999999" }, credit as object])).toBe("INVALID_INPUT");
    const steps = [{ roleId: null, requiredCount: 1 }];
    const tiers = [{ upTo: "1.5", steps }, { upTo: "9", steps }, { upTo: null, steps }];
    expect((await owner.client.post(`${o.root}/approvals/policies`, { operation: "journal_entry", tiers })).code).toBe("INVALID_INPUT");
    expect(await bad([{ ...debit, credit: "100" }, credit as object])).toBe("INVALID_INPUT");
    expect(await bad([{ ...debit, accountId: "other" }, credit as object])).toBe("UNKNOWN_ACCOUNT");
    expect(await bad([{ ...debit, poolId: "x" }, { ...credit, poolId: "x" }])).toBe("UNKNOWN_POOL");
    expect((await ask(entry("100", "2026-08-10", "1010", "3000"))).code).toBe("CONTROL_ACCOUNT");
    expect((await ask(entry("100", "2025-01-01"))).code).toBe("NO_PERIOD");
  });

  it("act once when the same command arrives twice, even together", async () => {
    const key = crypto.randomUUID();
    const replies = await Promise.all([ask(entry("100"), key), ask(entry("100"), key), ask(entry("100"), key)]);
    expect(new Set(replies.map((r) => r.data.id)).size).toBe(1);
    expect((await ask(entry("200"), key)).code).toBe("KEY_REUSED");
    expect((await ask(entry("100"), "short")).code).toBe("IDEMPOTENCY_KEY_REQUIRED");
    expect(await o.list(owner, "/approvals")).toHaveLength(1);
  });

  it("are corrected once, by an exact reversal", async () => {
    await post(entry("700"));
    const [original] = await entries();
    const reverse = () => accountant.client.post(path(`/entries/${String(original?.id)}/reverse`), { date: "2026-08-11", reason: "Wrong account" });
    const [first, second] = [await reverse(), await reverse()];
    expect((await o.decide(owner, first.data.id)).data.status).toBe("approved");
    expect(await o.decide(owner, second.data.id)).toMatchObject({ status: 409, code: "RULE_BROKEN" });
    expect((await reverse()).code).toBe("ALREADY_REVERSED");
    expect(await entries()).toMatchObject([{ reversalOf: original?.id }, { reversed: true }]);
    expect((await balance()).totalDebit).toBe("0");
  });
});

describe("periods", () => {
  it("stop entries once closed, and reopen only with another person's approval", async () => {
    const [period] = await o.list(owner, "/accounting/periods");
    const late = await ask(entry("100"));
    expect((await owner.client.post(path(`/periods/${String(period?.id)}/close`))).status).toBe(200);
    expect(await o.decide(owner, late.data.id)).toMatchObject({ status: 409, code: "RULE_BROKEN" });
    expect(await entries()).toHaveLength(0);
    expect((await ask(entry("100"))).code).toBe("PERIOD_CLOSED");

    const { data } = await owner.client.post(path(`/periods/${String(period?.id)}/reopen`), { reason: "Missing invoice" });
    expect((await o.decide(owner, data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    const second = await o.join("owner");
    expect((await o.decide(second, data.id)).data.status).toBe("approved");
    expect((await o.decide(owner, late.data.id)).data.status).toBe("approved");
  });

  it("cannot overlap, and close in order", async () => {
    const add = (startDate: string, endDate: string) => owner.client.post(path("/periods"), { startDate, endDate });
    expect((await add("2026-12-31", "2027-06-30")).code).toBe("RULE_BROKEN");
    expect((await add("2027-01-01", "2027-06-30")).status).toBe(200);
    const [newer] = await o.list(owner, "/accounting/periods");
    expect((await owner.client.post(path(`/periods/${String(newer?.id)}/close`))).code).toBe("CANNOT_CLOSE");
    expect((await owner.client.post(path("/setup"), { startDate: "2028-01-01", endDate: "2028-12-31" })).code).toBe("ALREADY_SET_UP");
  });
});

it("keeps the trial balance equal through a random sequence", async () => {
  const usable = ["1000", "1010", "1200", "2000", "3100", "4000", "5100"];
  const pick = <T>(list: T[]) => list[crypto.getRandomValues(new Uint32Array(1))[0]! % list.length] as T;
  const log: string[] = [];
  let expected = 0n;
  for (let i = 0; i < 15; i++) {
    const [debit, amount] = [pick(usable), String(1 + (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0))];
    const credit = pick(usable.filter((c) => c !== debit));
    log.push(`${debit} ${credit} ${amount}`);
    expect((await post(entry(amount, "2026-09-01", debit, credit))).data.status, log.join("; ")).toBe("approved");
    expected += BigInt(amount);
  }
  const { totalDebit, totalCredit } = await balance();
  expect(totalDebit, log.join("; ")).toBe(totalCredit);
  const [sums] = await all("SELECT CAST(SUM(debit) AS TEXT) AS d, CAST(SUM(credit) AS TEXT) AS c FROM journal_lines WHERE org_id = ?", o.org);
  expect(sums).toEqual({ d: expected.toString(), c: expected.toString() });
  await expect(env.DB.prepare("UPDATE journal_lines SET debit = debit + 1 WHERE debit > 0 AND org_id = ?").bind(o.org).run()).rejects.toThrow("immutable");
});
