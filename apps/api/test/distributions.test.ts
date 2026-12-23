import { expect, it } from "vitest";
import { all } from "./client";
import { day, openFund, taka } from "./fund";

type F = Awaited<ReturnType<typeof openFund>>;
const declare = (f: F, declared: string, more: object = {}) => ({ targetType: "pool", targetId: f.fund, declared, payOn: day(), reason: "Yearly profit", ...more });
async function withProfit(mode: "dynamic" | "fixed" = "dynamic") {
  const f = await openFund(mode);
  const people = [await f.holder("Amina"), await f.holder("Bashir"), await f.holder("Chandni")];
  for (const p of people) {
    await f.must("/contributions", f.money(p, taka(1000)));
    if (mode === "fixed") await f.must("/funds/unit-changes", { poolId: f.fund, kind: "issue", shareholderId: p, units: "1000000", reason: "Agreed" });
  }
  const land = await f.invest("Land", taka(500));
  await f.must("/investments/income", { investmentId: land, amount: taka(100), date: day(), description: "Rent" });
  return { ...f, people, land };
}

it("pays exactly the approved profit, takes tax per line, and never twice", async () => {
  const f = await withProfit();
  expect((await f.act("/distributions", declare(f, "10001"))).code).toBe("MORE_THAN_PROFIT");
  await f.must("/distributions", declare(f, "10000", { withholdingBp: 1000 }));
  const [d] = await f.o.list(f.approver, "/distributions");
  const lines = d?.lines as { gross: string; withholding: string; net: string }[];
  expect(lines.map((l) => l.gross).sort()).toEqual(["3333", "3333", "3334"]);
  expect(lines.map((l) => l.withholding)).toEqual(["333", "333", "333"]);
  expect((await f.payouts()).map((p) => p.amount).sort()).toEqual(["3000", "3000", "3001"]);
  expect(await f.details()).toMatchObject({ distributable: "0", netAssets: taka(3000), realizedProfit: "10000" });
  expect((await f.act("/distributions", declare(f, "1"))).code).toBe("MORE_THAN_PROFIT");
});

it("never shares paper gains or capital", async () => {
  const f = await withProfit();
  await f.must("/investments/value", { investmentId: f.land, value: taka(5000), valuedOn: day(), method: "Appraisal" });
  expect((await f.details()).distributable).toBe("10000");
  await f.must("/capital-returns", { poolId: f.fund, amount: taka(300), reason: "Spare cash" });
  expect(await f.details()).toMatchObject({ distributable: "10000", capital: taka(2700), realizedProfit: "10000" });
  expect((await f.act("/capital-returns", { poolId: f.fund, amount: taka(2301), reason: "Too much" })).code).toBe("NOT_ENOUGH_CASH");
});

it("freezes holdings while waiting, and allows one at a time", async () => {
  const f = await withProfit();
  const { data } = await f.send(f.asker, "/distributions", declare(f, "5000"));
  expect(data.id).toBeTruthy();
  expect((await f.send(f.asker, "/distributions", declare(f, "100"))).code).toBe("RULE_BROKEN");
  expect((await f.act("/withdrawals", { poolId: f.fund, shareholderId: f.people[0], units: "1000000", reason: "Leaving" })).code).toBe("BLOCKED");
  const [request] = await f.o.list(f.approver, "/approvals");
  await f.o.decide(f.approver, request?.id, { decision: "reject", reason: "Too low" });
  expect((await f.o.list(f.approver, "/distributions"))[0]?.status).toBe("rejected");
  await f.must("/withdrawals", { poolId: f.fund, shareholderId: f.people[0], units: "1000000", reason: "Leaving" });
});

it("checks the profit again at the final approval", async () => {
  const f = await withProfit();
  await f.send(f.asker, "/distributions", declare(f, "10000"));
  const [request] = await f.o.list(f.approver, "/approvals");
  await f.must("/expenses", { poolId: f.fund, amount: "1", date: day(), description: "Bank fee" });
  expect(await f.o.decide(f.approver, request?.id)).toMatchObject({ status: 409, code: "MORE_THAN_PROFIT" });
  expect(await f.payouts()).toEqual([]);
});

it("splits by hand only when it adds up, and then no listed person may approve", async () => {
  const f = await withProfit();
  const third = await f.o.join("owner");
  const own = await f.holder("Third", third.membershipId);
  await f.must("/contributions", f.money(own, taka(1000)));
  const lines = (a: string) => [{ shareholderId: own, amount: a }, { shareholderId: f.people[0], amount: "4000" }];
  expect((await f.act("/distributions", declare(f, "10000", { manualLines: lines("5999") }))).code).toBe("INVALID_INPUT");
  await f.send(f.asker, "/distributions", declare(f, "10000", { manualLines: lines("6000") }));
  const [request] = await f.o.list(f.approver, "/approvals");
  expect((await f.o.decide(third, request?.id)).code).toBe("OWN_RECORD");
  expect((await f.o.decide(f.approver, request?.id)).data.status).toBe("approved");
});

it("gives a part-paid fixed holder their full agreed share", async () => {
  const f = await withProfit("fixed");
  const late = await f.holder("Late");
  await f.must("/funds/unit-changes", { poolId: f.fund, kind: "issue", shareholderId: late, units: "1000000", reason: "Agreed" });
  await f.must("/distributions", declare(f, "10000"));
  expect((await f.payouts()).map((p) => p.amount)).toEqual(["2500", "2500", "2500", "2500"]);
});

it("moves what was paid along with transferred units", async () => {
  const f = await withProfit();
  const [from, to] = f.people;
  await f.must("/funds/unit-changes", { poolId: f.fund, kind: "transfer", shareholderId: from, toShareholderId: to, units: "4000000", reason: "Sold" });
  expect((await f.details()).holders).toMatchObject([{ units: "6000000", capital: taka(600) }, { units: "14000000", capital: taka(1400) }, {}]);
  expect((await f.act("/funds/unit-changes", { poolId: f.fund, kind: "issue", shareholderId: from, units: "1", reason: "Gift" })).code).toBe("DYNAMIC_FUND");
});

it("shares the organization's own profit by shares, apart from any fund", async () => {
  const f = await withProfit();
  const classId = String((await f.send(f.asker, "/ownership/classes", { name: "Ordinary", authorizedShares: "100" })).data.id);
  for (const [i, shares] of ["75", "25"].entries()) {
    await f.must("/ownership/changes", { kind: "issue", shareClassId: classId, shareholderId: f.people[i], shares, effectiveDate: day(), reason: "Founding" });
  }
  const accounts = await f.o.list(f.approver, "/accounting/accounts");
  const id = (code: string) => accounts.find((a) => a.code === code)?.id;
  await f.must("/accounting/entries", { date: day(), description: "Fees earned", lines: [{ accountId: id("1010"), debit: "1000" }, { accountId: id("4900"), credit: "1000" }] });
  await f.must("/distributions", { targetType: "share_class", targetId: classId, declared: "1000", payOn: day(5), reason: "Dividend" });
  expect((await f.payouts()).map((p) => [p.amount, p.dueOn]).sort()).toEqual([["250", day(5)], ["750", day(5)]]);
  expect((await f.details()).distributable).toBe("10000");
});

it("stays correct through a random sequence of operations", async () => {
  const f = await withProfit();
  const pick = (n: number) => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 0) % n;
  const log: string[] = [];
  for (let i = 0; i < 18; i++) {
    const person = f.people[pick(3)] as string;
    const amount = String(1 + pick(40_000));
    const [path, body] = ([
      ["/contributions", f.money(person, amount)],
      ["/withdrawals", { poolId: f.fund, shareholderId: person, units: String(1 + pick(2_000_000)), reason: "Some" }],
      ["/investments/income", { investmentId: f.land, amount, date: day(), description: "Rent" }],
      ["/investments/value", { investmentId: f.land, value: amount, valuedOn: day(), method: "Estimate" }],
      ["/investments/fund", { investmentId: f.land, amount, date: day(), description: "More" }],
      ["/expenses", { poolId: f.fund, amount, date: day(), description: "Cost" }],
    ] as const)[pick(6)] as [string, object];
    const { status, code } = await f.act(path, body);
    log.push(`${path} ${JSON.stringify(body)} ${status} ${code ?? ""}`);
    expect([200, 409, 422], log.join("\n")).toContain(status);
    // Worked out here from raw rows, apart from the code under test.
    const [sums] = await all(
      `SELECT SUM(l.debit) = SUM(l.credit) AS balanced, SUM(CASE WHEN a.code = '1010' THEN l.debit - l.credit ELSE 0 END) AS cash,
         SUM(CASE WHEN a.type IN ('asset', 'liability') THEN l.debit - l.credit ELSE 0 END) AS net, SUM(CASE WHEN a.type NOT IN ('asset', 'liability') THEN l.credit - l.debit ELSE 0 END) AS equity
       FROM journal_lines l JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id WHERE l.org_id = ? AND l.pool_id = ?`, f.o.org, f.fund,
    );
    const fund = await f.details();
    expect(sums?.balanced, log.join("\n")).toBe(1);
    expect(Number(sums?.cash), log.join("\n")).toBeGreaterThanOrEqual(0);
    expect([fund.netAssets, sums?.net], log.join("\n")).toEqual([String(sums?.equity), sums?.equity]);
    const owed = (await all("SELECT COALESCE(SUM(amount), 0) AS n FROM payouts WHERE org_id = ? AND paid_on IS NULL", f.o.org))[0]?.n;
    const [payable] = await all("SELECT SUM(l.credit - l.debit) AS n FROM journal_lines l JOIN accounts a ON a.org_id = l.org_id AND a.id = l.account_id WHERE l.org_id = ? AND a.code = '2200'", f.o.org);
    expect(payable?.n ?? 0, log.join("\n")).toBe(owed);
  }
});

it("matches bank lines to the ledger only when they agree, and imports a statement once", async () => {
  const f = await withProfit();
  const bank = (await f.o.list(f.approver, "/accounting/accounts")).find((a) => a.code === "1010")?.id as string;
  const lines = [{ accountId: bank, postedOn: day(), amount: taka(1000), description: "Deposit" }, { accountId: bank, postedOn: day(), amount: taka(1000), description: "Deposit" }, { accountId: bank, postedOn: day(), amount: "-5", description: "Fee" }];
  const load = () => f.send(f.approver, "/accounting/reconciliation/import", { lines });
  expect((await load()).data.added).toBe(3);
  expect((await load()).data.added).toBe(0);
  type View = { statement: { id: string; amount: string; entryNo: number | null }[]; ledger: { entryId: string; lineNo: number; amount: string }[] };
  const view = async () => (await f.approver.client.get(`${f.o.root}/accounting/reconciliation/${bank}`)).data as unknown as View;
  const before = await view();
  const target = before.ledger.find((l) => l.amount === taka(1000));
  const match = (statementLineId: string | undefined) => f.send(f.approver, "/accounting/reconciliation/match", { statementLineId, entryId: target?.entryId, lineNo: target?.lineNo });
  expect((await match(before.statement.find((s) => s.amount === "-5")?.id)).code).toBe("RULE_BROKEN");
  const [first, second] = before.statement.filter((s) => s.amount === taka(1000));
  expect((await match(first?.id)).status).toBe(200);
  expect((await match(second?.id)).code).toBe("RULE_BROKEN");
  expect((await view()).ledger).toHaveLength(before.ledger.length - 1);
  expect((await f.approver.client.call("DELETE", `${f.o.root}/accounting/reconciliation/match/${String(first?.id)}`)).status).toBe(200);
  expect((await view()).ledger).toHaveLength(before.ledger.length);
});
