import { contributionInputSchema } from "@cop/contracts";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { askContribution } from "../src/modules/capital/requests";
import { split } from "../src/modules/capital/split";
import { runGuarded } from "../src/platform/guard";
import { all } from "./client";
import { day, openFund, taka } from "./fund";

let f: Awaited<ReturnType<typeof openFund>>;
beforeEach(async () => {
  f = await openFund();
});

describe("unit price", () => {
  it("lets a late joiner pay the current value, as in the requirements", async () => {
    const [rahim, karim] = [await f.holder("Rahim"), await f.holder("Karim")];
    await f.must("/contributions", f.money(rahim, taka(100_000)));
    const land = await f.invest("Land", taka(80_000));
    await f.must("/investments/value", { investmentId: land, value: taka(100_000), valuedOn: day(), method: "Appraisal" });
    expect(await f.details()).toMatchObject({ netAssets: taka(120_000), totalUnits: "1000000000", paperGain: taka(20_000), realizedProfit: "0", distributable: "0" });
    await f.must("/contributions", f.money(karim, taka(60_000)));
    expect((await f.details()).holders).toMatchObject([{ legalName: "Karim", units: "500000000", capital: taka(60_000) }, { legalName: "Rahim", units: "1000000000", capital: taka(100_000) }]);
  });

  it("holds money as a debt to the shareholder while a valuation is too old", async () => {
    const [rahim, karim] = [await f.holder("Rahim"), await f.holder("Karim")];
    await f.must("/contributions", f.money(rahim, taka(100_000), { receivedOn: day(-200) }));
    const land = await f.invest("Land", taka(80_000), day(-100));
    await f.must("/contributions", f.money(karim, taka(60_000)));
    expect(await f.details()).toMatchObject({ netAssets: taka(100_000), totalUnits: "1000000000", blocked: expect.stringContaining("Land") as string });
    const waiting = (await f.o.list(f.approver, "/contributions")).find((c) => c.awaitingUnits);
    expect((await f.act("/contributions/issue-units", { contributionId: waiting?.id })).code).toBe("BLOCKED");
    expect((await f.act("/withdrawals", { poolId: f.fund, shareholderId: rahim, units: "1", reason: "Leaving" })).code).toBe("BLOCKED");
    // The waiting money belongs to Karim, so the fund can't spend it.
    expect((await f.act("/investments/fund", { investmentId: land, amount: taka(20_001), date: day(), description: "More" })).code).toBe("NOT_ENOUGH_CASH");
    await f.must("/investments/value", { investmentId: land, value: taka(100_000), valuedOn: day(), method: "Appraisal" });
    await f.must("/contributions/issue-units", { contributionId: waiting?.id });
    expect(await f.details()).toMatchObject({ netAssets: taka(180_000), totalUnits: "1500000000", blocked: null });
    expect((await f.act("/contributions/issue-units", { contributionId: waiting?.id })).status).toBe(404);
  });

  it("changes how old a valuation may be only with another person's approval", async () => {
    const rahim = await f.holder("Rahim");
    await f.must("/contributions", f.money(rahim, taka(1000), { receivedOn: day(-60) }));
    await f.invest("Land", taka(1000), day(-60));
    const { data } = await f.send(f.asker, "/approvals/valuation-limit", { days: 30 });
    expect((await f.o.decide(f.asker, data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    expect((await f.details()).blocked).toBeNull();
    await f.o.decide(f.approver, data.id);
    expect((await f.details()).blocked).toContain("30 days");
  });
});

describe("contributions", () => {
  it("count only verified money, may be partial and unequal, and can't exceed the commitment", async () => {
    const [rahim, karim] = [await f.holder("Rahim"), await f.holder("Karim")];
    const call = { poolId: f.fund, dueDate: day(30), reason: "First call", lines: [{ shareholderId: rahim, amount: taka(50_000) }, { shareholderId: karim, amount: taka(10_000) }] };
    await f.must("/capital-calls", call);
    const mine = (await f.o.list(f.approver, "/commitments")).find((c) => c.legalName === "Rahim");
    await f.send(f.asker, "/contributions", f.money(rahim, taka(30_000), { commitmentId: mine?.id }));
    expect((await f.details()).netAssets).toBe("0");
    await f.must("/contributions", f.money(rahim, taka(20_000), { commitmentId: mine?.id }));
    expect((await f.details()).holders).toMatchObject([{ legalName: "Karim", paid: "0", outstanding: taka(10_000) }, { legalName: "Rahim", units: "200000000", paid: taka(20_000), outstanding: taka(30_000) }]);
    expect((await f.act("/contributions", f.money(rahim, taka(30_001), { commitmentId: mine?.id }))).code).toBe("TOO_MUCH");
    expect((await f.act("/contributions", f.money(karim, taka(1), { commitmentId: mine?.id }))).code).toBe("WRONG_COMMITMENT");
    await f.must("/commitments/cancel", { commitmentId: mine?.id, reason: "Agreed" });
    expect((await f.details()).holders).toMatchObject([{}, { committed: "0", outstanding: "0", paid: taka(20_000) }]);
  });

  it("record one bank reference once, even when two approvals arrive together", async () => {
    const rahim = await f.holder("Rahim");
    const body = f.money(rahim, taka(500), { reference: "TRX-1" });
    // Prepared before the first is saved, like two requests that arrive at the same moment.
    const [asker] = await all("SELECT user_id FROM memberships WHERE org_id = ? AND id = ?", f.o.org, f.asker.membershipId);
    const access = { orgId: f.o.org, membershipId: f.asker.membershipId, userId: String(asker?.user_id), timezone: "Asia/Dhaka", rules: [] };
    const second = await askContribution(env.DB, { requestId: "r", ip: null }, access, contributionInputSchema.parse({ ...body, reference: "trx-1" }));
    const first = await f.send(f.asker, "/contributions", body);
    expect((await f.send(f.asker, "/contributions", { ...body, reference: "trx-1" })).code).toBe("ALREADY_WAITING");
    expect(await runGuarded(env.DB, second.statements)).toBe(true);
    const results = await Promise.all([first.data.id, second.result.id].map((id) => f.o.decide(f.approver, id)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await f.details()).netAssets).toBe(taka(500));
    expect((await f.act("/contributions", body)).code).toBe("ALREADY_RECORDED");
  });

  it("let a shareholder report and see only their own, and approve none", async () => {
    const member = await f.o.join("shareholder");
    const [own, other] = [await f.holder("Own", member.membershipId), await f.holder("Other")];
    await f.must("/contributions", f.money(other, taka(700)));
    expect((await f.send(member, "/contributions", f.money(other, taka(1)))).code).toBe("NOT_ALLOWED");
    expect(await f.o.list(member, "/funds")).toEqual([]);
    expect((await member.client.get(`${f.o.root}/funds/${f.fund}`)).status).toBe(403);
    const { data } = await f.send(member, "/contributions", f.money(own, taka(300)));
    expect((await f.o.decide(member, data.id)).status).toBe(403);
    await f.o.decide(f.approver, data.id);
    expect(await f.o.list(member, "/contributions")).toMatchObject([{ legalName: "Own" }]);
    expect(await f.o.list(member, "/funds")).toHaveLength(1);
    expect((await f.details(member)).holders).toMatchObject([{ legalName: "Own" }]);
    expect((await f.send(member, "/payouts/pay", { payoutId: "x", paidOn: day(), method: "cash", reference: "abc" })).status).toBe(404);
  });
});

describe("withdrawals", () => {
  async function twoHolders() {
    const [rahim, karim] = [await f.holder("Rahim"), await f.holder("Karim")];
    await f.must("/contributions", f.money(rahim, taka(50_000)));
    await f.must("/contributions", f.money(karim, taka(50_000)));
    return { rahim, karim, land: await f.invest("Land", taka(20_000)) };
  }
  const leave = (shareholderId: string, units = "500000000") => f.act("/withdrawals", { poolId: f.fund, shareholderId, units, reason: "Leaving" });

  it("pay realized gains, split into capital and gain", async () => {
    const { rahim, land } = await twoHolders();
    await f.must("/investments/income", { investmentId: land, amount: taka(20_000), date: day(), description: "Rent" });
    expect((await leave(rahim)).data.status).toBe("approved");
    expect(await f.payouts()).toMatchObject([{ kind: "withdrawal", amount: taka(60_000), paidOn: null }]);
    expect(await f.details()).toMatchObject({ netAssets: taka(60_000), distributable: taka(10_000), capital: taka(50_000) });
  });

  it("leave paper gains behind, and share paper losses", async () => {
    const { rahim, karim, land } = await twoHolders();
    await f.must("/investments/value", { investmentId: land, value: taka(40_000), valuedOn: day(), method: "Appraisal" });
    await leave(rahim, "250000000");
    expect(await f.payouts()).toMatchObject([{ amount: taka(25_000) }]);
    await f.must("/investments/value", { investmentId: land, value: "0", valuedOn: day(), method: "Failed" });
    // 75,000 of capital less the 20,000 lost, for 250 of 750 units.
    await leave(karim, "250000000");
    expect((await f.payouts()).map((p) => p.amount)).toContain("1833333");
    const lines = (await f.entries()).flatMap((e) => e.lines as { accountCode: string; credit: string }[]);
    expect(lines.find((l) => l.accountCode === "3300")?.credit).toBe(String(2_500_000 - 1_833_333));
  });

  it("never leave paper gains without an owner", async () => {
    const { rahim, karim, land } = await twoHolders();
    await f.must("/investments/value", { investmentId: land, value: taka(40_000), valuedOn: day(), method: "Appraisal" });
    await leave(rahim);
    expect((await leave(karim)).code).toBe("PAPER_GAIN_LEFT");
  });

  it("let only one of two simultaneous withdrawals of the same units through", async () => {
    const { rahim } = await twoHolders();
    const ask = () => f.send(f.asker, "/withdrawals", { poolId: f.fund, shareholderId: rahim, units: "500000000", reason: "Leaving" });
    const asked = [await ask(), await ask()];
    const results = await Promise.all(asked.map((a) => f.o.decide(f.approver, a.data.id)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await f.payouts()).toHaveLength(1);
  });

  it("are paid once, with a second person's confirmation", async () => {
    const { rahim } = await twoHolders();
    await leave(rahim);
    const [due] = await f.payouts();
    const pay = { payoutId: due?.id, paidOn: day(), method: "bank_transfer", reference: "OUT-1" };
    const asked = [await f.send(f.asker, "/payouts/pay", pay), await f.send(f.asker, "/payouts/pay", pay)];
    expect((await f.o.decide(f.asker, asked[0]?.data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    const results = await Promise.all(asked.map((a) => f.o.decide(f.approver, a.data.id)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await f.payouts()).toMatchObject([{ paidOn: day(), reference: "OUT-1" }]);
    expect((await f.details()).cash).toBe(taka(30_000));
  });
});

describe("investments", () => {
  it("turn a paper gain into a realized one at a sale, once", async () => {
    const rahim = await f.holder("Rahim");
    await f.must("/contributions", f.money(rahim, taka(1000)));
    const land = await f.invest("Land", taka(800));
    await f.must("/investments/value", { investmentId: land, value: taka(1200), valuedOn: day(), method: "Appraisal" });
    await f.must("/investments/sell", { investmentId: land, amount: taka(600), costSold: taka(400), date: day(), description: "Half sold" });
    expect(await f.details()).toMatchObject({ netAssets: taka(1400), realizedProfit: taka(200), paperGain: taka(200) });
    await f.must("/investments/sell", { investmentId: land, amount: taka(300), date: day(), description: "Rest sold" });
    expect(await f.details()).toMatchObject({ netAssets: taka(1100), cash: taka(1100), realizedProfit: taka(100), paperChange: "0", investments: [{ status: "exited", cost: "0", realized: taka(100) }] });
    expect((await f.act("/investments/sell", { investmentId: land, amount: "1", date: day(), description: "Again" })).code).toBe("MORE_THAN_COST");
  });

  it("can't spend more than the fund's free cash, even together", async () => {
    const rahim = await f.holder("Rahim");
    await f.must("/contributions", f.money(rahim, taka(1000)));
    const land = await f.invest("Land", taka(100));
    const ask = () => f.send(f.asker, "/investments/fund", { investmentId: land, amount: taka(600), date: day(), description: "More" });
    const asked = [await ask(), await ask()];
    const results = await Promise.all(asked.map((a) => f.o.decide(f.approver, a.data.id)));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await f.details()).cash).toBe(taka(300));
    expect((await f.act("/expenses", { poolId: f.fund, amount: taka(301), date: day(), description: "Fees" })).code).toBe("NOT_ENOUGH_CASH");
    expect((await f.act("/expenses", { poolId: f.fund, amount: taka(1), date: day(1), description: "Fees" })).code).toBe("FUTURE_DATE");
  });

  it("of one person's own have their own participants, apart from funds and shares", async () => {
    const rahim = await f.holder("Rahim");
    const { data } = await f.send(f.asker, "/investments", { name: "Shop", category: "Business", startDate: day() });
    const shop = (await f.o.list(f.approver, "/investments")).find((i) => i.id === data.id);
    expect(shop).toMatchObject({ poolKind: "direct", status: "planned" });
    await f.must("/contributions", f.money(rahim, taka(10), { poolId: shop?.poolId }));
    expect((await f.details()).holders).toEqual([]);
    expect((await f.send(f.asker, "/investments", { name: "Second", category: "Business", poolId: shop?.poolId, startDate: day() })).code).toBe("ONE_ONLY");
  });

  it("can't be reached from another organization", async () => {
    const rahim = await f.holder("Rahim");
    await f.must("/contributions", f.money(rahim, taka(1000)));
    const land = await f.invest("Land", taka(100));
    const other = await openFund();
    expect((await other.send(other.asker, "/investments/fund", { investmentId: land, amount: "1", date: day(), description: "Theirs" })).status).toBe(404);
    expect((await other.send(other.asker, "/contributions", other.money(rahim, "1"))).status).toBe(404);
    expect((await other.send(other.asker, "/contributions", { ...other.money(await other.holder("X"), "1"), poolId: f.fund })).status).toBe(404);
    expect((await other.approver.client.get(`${other.o.root}/funds/${f.fund}`)).status).toBe(404);
  });
});

it("applies a denial on one fund to approvals about it", async () => {
  const rahim = await f.holder("Rahim");
  const denied = await f.approver.client.post(`${f.o.root}/permissions/members/${(await f.o.list(f.approver, "/memberships")).find((m) => m.email === f.asker.email)?.id as string}/grants`, {
    permission: "contribution.approve", effect: "deny", scopeType: "pool", scopeId: f.fund, reason: "Family member",
  });
  expect(denied.status).toBe(200);
  const { data } = await f.send(f.approver, "/contributions", f.money(rahim, taka(5)));
  expect((await f.o.decide(f.asker, data.id)).code).toBe("NOT_ALLOWED");
});

it("splits every amount exactly, and always the same way", () => {
  const parts = ["c", "a", "b"].map((id) => ({ id, quantity: 1n }));
  expect([...split(10_000_000n, parts)]).toEqual([["c", 3_333_333n], ["a", 3_333_334n], ["b", 3_333_333n]]);
  for (let i = 0; i < 300; i++) {
    const [amount = 0, ...weights] = crypto.getRandomValues(new Uint32Array(9));
    const result = split(BigInt(amount), weights.map((w, n) => ({ id: String(n), quantity: BigInt(w) + 1n })));
    expect([...result.values()].reduce((a, b) => a + b, 0n)).toBe(BigInt(amount));
  }
});

it("keeps contributions, valuations and payouts as they were", async () => {
  const rahim = await f.holder("Rahim");
  await f.must("/contributions", f.money(rahim, taka(10)));
  await expect(all("UPDATE contributions SET amount = 1")).rejects.toThrow("are kept");
  await expect(all("DELETE FROM contributions")).rejects.toThrow("are kept");
  await f.must("/withdrawals", { poolId: f.fund, shareholderId: rahim, units: "50000", reason: "Some" });
  await expect(all("UPDATE payouts SET amount = 1")).rejects.toThrow("record");
});
