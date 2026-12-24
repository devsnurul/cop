import { COST_CODE, CAPITAL_CODE, NOT_FROM_OLD_BOOKS, parseOpening, type Account, type FinancialStatements, type ShareholderStatement } from "@cop/contracts";
import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { CONTROL_KEYS, DEFAULT_CHART } from "../src/modules/accounting/chart";
import { findProblems } from "../src/platform/integrity";
import { day, openFund, taka } from "./fund";
import type { Row } from "./organization";

type Fund = Awaited<ReturnType<typeof openFund>>;
type Side = { debit?: string; credit?: string; shareholderId?: string; investmentId?: string; units?: string };
const PATH = "/accounting/opening-balances";

async function books(mode: "dynamic" | "fixed" = "dynamic") {
  const f = await openFund(mode);
  const accounts = (await f.approver.client.get(`${f.o.root}/accounting/accounts`)).data as unknown as Account[];
  const line = (code: string, side: Side) => ({ accountId: accounts.find((a) => a.code === code)?.id ?? "", ...side });
  const [rina, karim] = [await f.holder("Rina"), await f.holder("Karim")];
  const investment = String((await f.send(f.asker, "/investments", { name: "Shop", category: "Real estate", poolId: f.fund, startDate: day(-10) })).data.id);
  /** 1,500 of assets, of which 1,200 is capital and 300 is profit of the past. */
  const lines = (units: [string, string] | null = null) => [
    line("1010", { debit: taka(1000) }), line("1500", { debit: taka(500), investmentId: investment }), line("3100", { credit: taka(300) }),
    line("3000", { credit: taka(900), shareholderId: rina, ...(units && { units: units[0] }) }), line("3000", { credit: taka(300), shareholderId: karim, ...(units && { units: units[1] }) }),
  ];
  const body = (more: object = {}) => ({ poolId: f.fund, date: day(-5), lines: lines(), ...more });
  const reverse = async () => {
    const entry = (await f.entries()).find((e: Row) => e.sourceType === "opening_balance" && !e.reversed);
    return f.act(`/accounting/entries/${String(entry?.id)}/reverse`, { date: day(), reason: "Wrong amounts" });
  };
  return { ...f, accounts, line, rina, karim, investment, lines, body, reverse };
}
const unitsOf = async (f: Fund) => Object.fromEntries((await f.details()).holders.filter((h) => h.units !== "0").map((h) => [String(h.legalName), String(h.units)]));
const problems = async (f: Fund) => JSON.stringify(await findProblems(env.DB)).includes(f.o.org);

describe("opening balances of a fund", () => {
  it("brings in money, investments, capital and past profit, and the fund works from there", async () => {
    const b = await books();
    await b.must(PATH, b.body());
    const fund = await b.details();
    expect(fund).toMatchObject({ netAssets: taka(1500), cash: taka(1000), capital: taka(1200), distributable: taka(300) });
    expect(await unitsOf(b)).toEqual({ Rina: "9000000", Karim: "3000000" });
    expect((await b.o.list(b.approver, "/investments"))[0]).toMatchObject({ cost: taka(500), value: taka(500), status: "active" });
    // Someone who joins now pays today's value, so 150 buys what 100 bought at first: 1 unit is worth 125.
    const late = await b.holder("Late");
    await b.must("/contributions", b.money(late, taka(250)));
    expect((await unitsOf(b)).Late).toBe("2000000");
    await b.must("/withdrawals", { poolId: b.fund, shareholderId: b.karim, units: "3000000", reason: "Leaves" });
    expect((await b.payouts())[0]).toMatchObject({ legalName: "Karim", amount: taka(375) });
    expect(await problems(b)).toBe(false);
  });

  it("uses the units that are given, and needs them in a fund with fixed shares", async () => {
    const b = await books();
    await b.must(PATH, b.body({ lines: b.lines(["5000000", "5000000"]) }));
    expect(await unitsOf(b)).toEqual({ Rina: "5000000", Karim: "5000000" });
    const fixed = await books("fixed");
    expect((await fixed.act(PATH, fixed.body())).code).toBe("UNITS_MISSING");
    await fixed.must(PATH, fixed.body({ lines: fixed.lines(["6000000", "4000000"]) }));
    expect(await unitsOf(fixed)).toEqual({ Rina: "6000000", Karim: "4000000" });
    expect(await problems(fixed)).toBe(false);
  });

  it("happens once, and never in a fund that is already in use", async () => {
    const b = await books();
    const first = await b.send(b.asker, PATH, b.body());
    expect((await b.send(b.asker, PATH, b.body())).code).toBe("ALREADY_WAITING");
    expect((await b.o.decide(b.asker, first.data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    // Money arrives while the request waits, so the balances no longer fit.
    await b.must("/contributions", b.money(b.rina, taka(100)));
    expect((await b.o.decide(b.approver, first.data.id)).code).toBe("ALREADY_RECORDED");
    expect(await unitsOf(b)).toEqual({ Rina: "1000000" });
    const other = await books();
    await other.must(PATH, other.body());
    expect((await other.send(other.asker, PATH, other.body())).code).toBe("ALREADY_RECORDED");
  });

  it("can be taken back with its units and corrected, but not after something else happened", async () => {
    const b = await books();
    await b.must(PATH, b.body());
    expect((await b.reverse()).data.status).toBe("approved");
    expect(await unitsOf(b)).toEqual({});
    expect(await b.details()).toMatchObject({ netAssets: "0", capital: "0" });
    await b.must(PATH, b.body({ date: day(), lines: b.lines(["1000000", "1000000"]) }));
    expect(await unitsOf(b)).toEqual({ Rina: "1000000", Karim: "1000000" });
    const entry = (await b.entries()).find((e: Row) => e.sourceType === "opening_balance" && !e.reversed);
    const asked = await b.send(b.asker, `/accounting/entries/${String(entry?.id)}/reverse`, { date: day(), reason: "Wrong again" });
    await b.must("/contributions", b.money(b.rina, taka(100)));
    expect((await b.o.decide(b.approver, asked.data.id)).code).toBe("FUND_IN_USE");
    expect((await b.reverse()).code).toBe("FUND_IN_USE");
    expect(await problems(b)).toBe(false);
  });

  it("shows brought-in money as there before, and the capital on the shareholder's statement", async () => {
    const b = await books();
    await b.must(PATH, b.body());
    const read = async (path: string) => (await b.approver.client.get(b.o.root + path)).data as unknown;
    const { cash, balance } = (await read(`/reports/statements?from=${day(-30)}&to=${day()}&poolId=${b.fund}`)) as FinancialStatements;
    expect([cash.opening, cash.closing, cash.groups.flatMap((g) => g.lines)]).toEqual([taka(1000), taka(1000), []]);
    expect(balance.totalAssets).toBe(balance.totalEquity);
    const statement = (await read(`/reports/shareholders/${b.rina}`)) as ShareholderStatement;
    expect(statement.movements).toMatchObject([{ kind: "opening", amount: taka(900), date: day(-5), paid: true }]);
    expect(statement.funds[0]).toMatchObject({ contributed: taka(900), capital: taka(900) });
  });

  it("refuses what would leave a record without its other half", async () => {
    const b = await books();
    const other = await books();
    const code = async (lines: object[], more: object = {}) => (await b.send(b.asker, PATH, b.body({ lines, ...more }))).code;
    const bank = b.line("1010", { debit: taka(100) });
    expect(await code([bank, b.line("3000", { credit: taka(100) })])).toBe("UNKNOWN_SHAREHOLDER");
    expect(await code([bank, b.line("3000", { credit: taka(100), shareholderId: other.rina })])).toBe("UNKNOWN_SHAREHOLDER");
    expect(await code([b.line("1500", { debit: taka(100), investmentId: other.investment }), b.line("3000", { credit: taka(100), shareholderId: b.rina })])).toBe("UNKNOWN_INVESTMENT");
    expect(await code([bank, b.line("3100", { credit: taka(100) })])).toBe("NO_HOLDERS");
    expect(await code([bank, b.line("3100", { credit: taka(100), units: "5" })])).toBe("WRONG_ACCOUNT");
    expect(await code([bank, b.line("3000", { credit: taka(50), shareholderId: b.rina }), b.line("3000", { credit: taka(50), shareholderId: b.rina })])).toBe("TWICE");
    expect(await code([bank, b.line("3000", { credit: taka(50), shareholderId: b.rina, units: "5" }), b.line("3000", { credit: taka(50), shareholderId: b.karim })])).toBe("UNITS_MISSING");
    expect(await code([bank, b.line("3000", { credit: taka(99), shareholderId: b.rina })])).toBe("INVALID_INPUT");
    for (const account of ["1590", "2100", "2200", "3200", "3300", "4200"]) expect(await code([bank, b.line(account, { credit: taka(100) })]), account).toBe("CONTROL_ACCOUNT");
    expect(await code(b.lines(), { poolId: other.fund })).toBe("UNKNOWN_POOL");
    expect(await code(b.lines(), { date: day(1) })).toBe("FUTURE_DATE");
    expect(await code(b.lines(), { date: "2019-12-31" })).toBe("NO_PERIOD");
    const reader = await b.o.join("auditor");
    expect((await b.send(reader, PATH, b.body())).status).toBe(403);
  });
});

it("brings in the organization's own balances once, next to entries that are already there", async () => {
  const b = await books();
  const own = { poolId: null, date: day(-5), lines: [b.line("1010", { debit: taka(70) }), b.line("3100", { credit: taka(70) })] };
  await b.must("/accounting/entries", { date: day(), description: "Rent", lines: [b.line("5310", { debit: taka(20) }), b.line("1010", { credit: taka(20) })] });
  expect((await b.send(b.asker, PATH, { ...own, lines: [b.line("1010", { debit: taka(70) }), b.line("3000", { credit: taka(70), shareholderId: b.rina })] })).code).toBe("CONTROL_ACCOUNT");
  await b.must(PATH, own);
  expect((await b.send(b.asker, PATH, own)).code).toBe("ALREADY_RECORDED");
  expect((await b.reverse()).data.status).toBe("approved");
  await b.must(PATH, own);
  await b.must(PATH, b.body());
  expect(await problems(b)).toBe(false);
});

describe("files with old balances", () => {
  const accounts = DEFAULT_CHART.map((a) => ({ id: a.code, code: a.code, name: a.name, control: a.event !== undefined && CONTROL_KEYS.includes(a.event) }));
  const known = {
    accounts, shareholders: [{ id: "rina", name: "Rina Akter" }, { id: "karim", name: "Karim" }], investments: [{ id: "shop", name: "Shop", poolId: "f1" }, { id: "farm", name: "Farm", poolId: "f2" }],
    funds: [{ id: "f1", name: "Growth", ownershipMode: "dynamic" as const }, { id: "f2", name: "Fixed", ownershipMode: "fixed" as const }],
  };
  const read = (lines: string) => parseOpening(`Fund,Date,Account,Shareholder,Investment,Units,Debit,Credit\n${lines}`, "2026-12-24", known).rows;

  it("knows the same accounts as the ledger", () => {
    const code = (event: string) => DEFAULT_CHART.find((a) => a.event === event)?.code;
    expect([code("shareholder_capital"), code("investment_cost")]).toEqual([CAPITAL_CODE, COST_CODE]);
    expect(accounts.filter((a) => a.control).map((a) => a.code).sort()).toEqual([CAPITAL_CODE, COST_CODE, ...Object.keys(NOT_FROM_OLD_BOOKS)].sort());
  });
  it("makes one set for each fund and one for the organization, and skips accounts without a balance", () => {
    const rows = read('Growth,2026-06-30,Bank,,,,"1,000",\n,,1010,,,,50,\ngrowth,,1500,,shop,,500,\nGrowth,,3000,rina akter,,12.5,,1500\nGrowth,,2000,,,,0,0\n,,Retained earnings,,,,,50');
    expect(rows.map((r) => r.error)).toEqual([null, null]);
    expect(rows[0]?.value).toEqual({
      poolId: "f1", date: "2026-06-30", amount: "150000",
      lines: [
        { accountId: "1010", shareholderId: null, investmentId: null, units: null, debit: "100000", credit: null }, { accountId: "1500", shareholderId: null, investmentId: "shop", units: null, debit: "50000", credit: null },
        { accountId: "3000", shareholderId: "rina", investmentId: null, units: "12500000", debit: null, credit: "150000" },
      ],
    });
    expect(rows[1]?.value).toMatchObject({ poolId: null, date: "2026-06-30", amount: "5000" });
  });
  const bank = "Growth,2026-06-30,1010,,,,100,\n";
  it.each([
    [`${bank}Growth,,3000,Rina Akter,,,,99`, 2, "Growth: Debits are ৳100.00"], [`${bank}Growth,,3000,Nobody,,,,100`, 3, "Shareholder: Nobody active"], [`${bank}Growth,,3000,,,,,100`, 3, "Shareholder: Fill in"],
    [`${bank}Growth,,3000,Karim,,,,50\nGrowth,,3000,Karim,,,,50`, 4, "Shareholder: Karim is here twice"], [`${bank}Growth,,3100,,,,,100`, 2, "Shareholder: Add a line"], [`${bank}Growth,,1500,,Farm,,100,`, 3, "Investment: Write"],
    [`${bank}Growth,,4200,,,,,100`, 3, "Account: 4200 Membership fees can't"], [`${bank}Growth,,Total,,,,100,100`, 3, "Account: Nothing"], [`${bank}Growth,,3000,Karim,,0,,100`, 3, "Units: Write"], [`${bank}Growth,,3000,Karim,,,100,`, 3, "Credit: 3000"],
    [`${bank}Growth,,3000,Karim,,5,,50\nGrowth,,3000,Rina Akter,,,,50`, 2, "Units: Fill them in"], [`${bank}Growth,2026-07-01,3000,Karim,,,,100`, 3, "Date: All"], ["Other,2026-06-30,1010,,,,5,", 2, "Fund: Use"], [",2026-06-30,3000,Karim,,,,5", 2, "Fund: 3000"],
    ["Fixed,2026-06-30,1010,,,,5,\nFixed,,3000,Karim,,,,5", 2, "Units: Fixed has fixed"], [",2027-01-01,1010,,,,5,\n,,3100,,,,,5", 2, "Date: This day"], [",,1010,,,,5,\n,,3100,,,,,5", 2, "Date: Write"], [`${bank}Growth,,3100,Karim,,,,5`, 3, "Shareholder: Only"],
  ])("refuses %j", (lines, line, start) => {
    const wrong = read(lines).find((r) => r.error);
    expect(wrong?.error?.startsWith(start), wrong?.error ?? "no error").toBe(true);
    expect(wrong?.line).toBe(line);
  });
});
