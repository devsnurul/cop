import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { notifyDecided } from "../src/modules/notifications/service";
import { toCsv } from "../src/modules/reporting/exports";
import { all, withMfa } from "./client";
import { day, openFund, taka } from "./fund";
import type { Row } from "./organization";

const get = async (f: Awaited<ReturnType<typeof openFund>>, path: string, by = f.approver) => by.client.get(f.o.root + path);
async function busyFund() {
  const f = await openFund();
  const member = await f.o.join("shareholder");
  const [own, other] = [await f.holder("Own", member.membershipId), await f.holder("Other")];
  await f.must("/contributions", f.money(own, taka(1000)));
  await f.must("/contributions", f.money(other, taka(3000)));
  const land = await f.invest("Land", taka(2000));
  await f.must("/investments/income", { investmentId: land, amount: taka(500), date: day(), description: "Rent" });
  await f.must("/expenses", { poolId: f.fund, investmentId: land, amount: taka(100), date: day(), description: "Repairs" });
  await f.must("/expenses", { poolId: f.fund, amount: taka(50), date: day(), description: "Bank fee" });
  await f.must("/investments/value", { investmentId: land, value: taka(2600), valuedOn: day(), method: "Appraisal" });
  return { ...f, member, own, other, land };
}

it("agree with the ledger, and keep paper gains out of profit", async () => {
  const f = await busyFund();
  await f.must("/distributions", { targetType: "pool", targetId: f.fund, declared: taka(200), payOn: day(), reason: "Profit" });
  await f.must("/payouts/pay", { payoutId: (await f.payouts()).find((p) => p.legalName === "Own")?.id, paidOn: day(), method: "bank_transfer", reference: "OUT-R1" });
  const { data } = await get(f, `/reports/statements?from=${day(-30)}&to=${day()}`);
  expect(data).toMatchObject({
    income: { grossProfit: taka(400), netProfit: taka(350) },
    balance: { profitToDate: taka(350), totalAssets: taka(4900), totalLiabilities: taka(150), totalEquity: taka(4750) },
    cash: { opening: "0", closing: taka(2300), groups: [{ group: "operating", total: taka(350) }, { group: "investing", total: taka(-2000) }, { group: "financing", total: taka(3950) }] },
  });
  const later = (await get(f, `/reports/statements?from=${day(1)}&to=${day(2)}&poolId=${f.fund}`)).data as unknown as { income: { netProfit: string }; cash: { opening: string } };
  expect([later.income.netProfit, later.cash.opening]).toEqual(["0", taka(2300)]);

  const board = (await get(f, "/analytics/dashboard")).data as unknown as { totals: Row; months: Row[]; forecast: Row[]; risks: string[] };
  expect(board.totals).toMatchObject({ capital: taka(4000), realizedProfit: taka(350), paperChange: taka(600), cash: taka(2300), payable: taka(150), investmentValue: taka(2600) });
  expect(board.months).toHaveLength(12);
  expect(board.months.at(-1)).toMatchObject({ profit: taka(350) });
  expect(board.forecast[0]).toMatchObject({ expectedOut: taka(150), cash: taka(2150) });
});

it("give a shareholder their own statement and nobody else's", async () => {
  const f = await busyFund();
  const own = (await get(f, `/reports/shareholders/${f.own}`, f.member)).data as unknown as { funds: Row[]; movements: Row[] };
  // A quarter of 4,950, and of the 4,350 that is not a paper gain.
  expect(own.funds).toMatchObject([{ contributed: taka(1000), value: taka(1237.5), withdrawable: taka(1087.5), profitPaid: "0" }]);
  expect(own.movements).toMatchObject([{ kind: "contribution", amount: taka(1000) }]);
  expect((await get(f, `/reports/shareholders/${f.other}`, f.member)).status).toBe(403);
  for (const path of ["/analytics/dashboard", `/reports/statements?from=${day()}&to=${day()}`, "/audit-logs", `/reports/export/ledger?from=${day()}&to=${day()}`]) {
    expect([path, (await get(f, path, f.member)).status]).toEqual([path, 403]);
  }
});

it("say in a statement which money has really moved", async () => {
  const f = await busyFund();
  const share = (amount: number) => f.must("/distributions", { targetType: "pool", targetId: f.fund, declared: taka(amount), payOn: day(), reason: "Profit" });
  await share(40);
  await f.must("/payouts/pay", { payoutId: (await f.payouts()).find((p) => p.legalName === "Own")?.id, paidOn: day(), method: "bank_transfer", reference: "OUT-R2" });
  await share(80);
  const { movements, funds } = (await get(f, `/reports/shareholders/${f.own}`, f.member)).data as unknown as { movements: Row[]; funds: Row[] };
  expect(funds).toEqual([expect.objectContaining({ profitPaid: taka(10) })]);
  expect(movements).toHaveLength(3);
  expect(movements).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "distribution", amount: taka(10), paid: true, note: "OUT-R2" }),
    expect.objectContaining({ kind: "distribution", amount: taka(20), paid: false, note: "Not paid yet" }),
    expect.objectContaining({ kind: "contribution", amount: taka(1000), paid: true }),
  ]));
});

it("export with permission, on the record, and safely for spreadsheets", async () => {
  const f = await busyFund();
  await f.must("/expenses", { poolId: f.fund, amount: "5", date: day(), description: "=HYPERLINK(\"x\")" });
  const range = `from=${day(-1)}&to=${day()}`;
  // Reading the reply as text drops the mark at the start, so that is checked on toCsv below.
  const { text: file } = await get(f, `/reports/export/ledger?${range}`);
  expect(file.startsWith("Entry,Date")).toBe(true);
  expect(file).toContain(`"'=HYPERLINK(""x"")"`);
  expect(file).toContain("1000.00");
  for (const name of ["trial-balance", "contributions", "commitments", "payouts", "distributions", "investments", "ownership", "audit-log"]) {
    expect([name, (await get(f, `/reports/export/${name}?${range}`)).headers.get("content-type")]).toEqual([name, "text/csv; charset=utf-8"]);
  }
  expect((await all("SELECT resource_id FROM audit_events WHERE org_id = ? AND action = 'report.exported'", f.o.org)).length).toBe(9);
  const auditor = await f.o.join("read_only");
  expect((await get(f, `/reports/export/ledger?${range}`, auditor)).status).toBe(403);
  expect(toCsv([["-5.20", "-x", "a,b"]])).toBe("\uFEFF-5.20,'-x,\"a,b\"\r\n");
});

it("show the audit log to those allowed", async () => {
  const f = await busyFund();
  const events = (await get(f, "/audit-logs?action=approval.approved")).data as unknown as Row[];
  expect(events.length).toBeGreaterThan(5);
  expect(events.every((e) => e.action === "approval.approved")).toBe(true);
});

it("tell the creator and the shareholder once, and respect email choices", async () => {
  const f = await openFund();
  const member = await f.o.join("shareholder");
  const own = await f.holder("Own", member.membershipId);
  const off = Object.fromEntries(["approval_needed", "request_decided", "capital_call", "money", "announcement"].map((k) => [k, k !== "money"]));
  expect((await member.client.call("PUT", "/notifications/preferences", off)).status).toBe(200);
  const { data } = await f.send(f.asker, "/contributions", f.money(own, taka(10)));
  await f.o.decide(f.approver, data.id);
  const requestId = String(data.id);
  for (let i = 0; i < 2; i++) await notifyDecided(env, { orgId: f.o.org, requestId }, "message-1");
  type List = { unread: number; items: Row[] };
  const mine = async () => (await member.client.get("/notifications")).data as unknown as List;
  expect((await mine()).items.filter((n) => n.title === "Your contribution was confirmed")).toHaveLength(1);
  expect(((await f.asker.client.get("/notifications")).data as unknown as List).items.map((n) => n.title)).toEqual(["Your request was approved"]);
  const emails = async (to: string) => (await all("SELECT json_extract(payload_json, '$.subject') AS s FROM outbox WHERE topic = 'email.send' AND json_extract(payload_json, '$.to') = ?", to)).map((e) => String(e.s));
  expect((await emails(member.email)).filter((s) => s.includes("contribution"))).toEqual([]);
  expect((await emails(f.asker.email)).filter((s) => s.includes("approved"))).toHaveLength(1);
  await member.client.post("/notifications/read");
  expect((await mine()).unread).toBe(0);
  expect((await member.client.post(`${f.o.root}/announcements`, { title: "Hello", body: "Everyone" })).status).toBe(403);
});

it("lets platform administrators suspend an organization, without seeing its money", async () => {
  const f = await openFund();
  const admin = await withMfa();
  expect((await admin.client.get("/platform/overview")).status).toBe(404);
  await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) SELECT id, 1 FROM users WHERE email = ?").bind(admin.email).run();
  expect((await admin.client.get("/platform/overview")).data.organizations).toBeGreaterThan(0);
  expect((await get(f, "/funds", admin)).status).toBe(404);
  const set = (status: string) => admin.client.post(`/platform/organizations/${f.o.org}/status`, { status, reason: "Complaint" });
  expect((await set("suspended")).status).toBe(200);
  expect((await get(f, "/funds")).code).toBe("ORGANIZATION_SUSPENDED");
  await set("active");
  expect((await get(f, "/funds")).status).toBe(200);
  expect(await all("SELECT action FROM audit_events WHERE org_id = ? AND action LIKE 'organization.%' ORDER BY created_at", f.o.org)).toMatchObject([{}, { action: "organization.suspended" }, { action: "organization.activated" }]);
});
