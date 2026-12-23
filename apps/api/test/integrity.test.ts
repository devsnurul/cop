import { env } from "cloudflare:workers";
import { expect, it } from "vitest";
import { checkIntegrity, findProblems } from "../src/platform/integrity";
import { all } from "./client";
import { day, openFund, taka } from "./fund";

it("finds nothing in healthy books, and names the organization when a rule was bypassed", async () => {
  const f = await openFund();
  const [rahim, karim] = [await f.holder("Rahim"), await f.holder("Karim")];
  await f.must("/contributions", f.money(rahim, taka(1000), { receivedOn: day(-200) }));
  await f.must("/withdrawals", { poolId: f.fund, shareholderId: rahim, units: "1000000", reason: "Needs cash" });
  // An old valuation, so Karim's money waits for units.
  await f.invest("Land", taka(100), day(-100));
  await f.must("/contributions", f.money(karim, taka(500)));
  expect(await findProblems(env.DB)).toEqual([]);

  await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) SELECT id, 0 FROM users WHERE email = ?").bind(f.approver.email).run();
  for (const { name } of await all("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN ('journal_lines', 'payouts')")) await env.DB.exec(`DROP TRIGGER ${String(name)}`);
  await env.DB.prepare("UPDATE journal_lines SET debit = debit + 1 WHERE org_id = ? AND debit > 0 AND entry_id = (SELECT id FROM journal_entries WHERE org_id = ? LIMIT 1)").bind(f.o.org, f.o.org).run();
  await env.DB.prepare("UPDATE payouts SET amount = amount + 1 WHERE org_id = ?").bind(f.o.org).run();
  expect(await findProblems(env.DB)).toEqual([
    { problem: "An entry does not balance", orgIds: [f.o.org] },
    { problem: "Money owed to shareholders differs from the ledger", orgIds: [f.o.org] },
  ]);
  await checkIntegrity(env.DB);
  const [mail] = await all("SELECT payload_json FROM outbox WHERE topic = 'email.send' ORDER BY created_at DESC LIMIT 1");
  expect(mail?.payload_json).toContain("daily check found a problem");
});
