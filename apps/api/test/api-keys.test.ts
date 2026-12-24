import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { all, Client, keyLimit, signedIn, testEnv, withToken } from "./client";
import { day, openFund, taka } from "./fund";
import type { Person } from "./organization";

const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
let f: Awaited<ReturnType<typeof openFund>>;
let holder: string;
beforeAll(async () => {
  f = await openFund();
  holder = await f.holder("Karim");
});
beforeEach(() => {
  keyLimit.success = true;
});

async function newKey(owner: Person, scope: "read" | "draft" = "read", root = f.o.root) {
  const { data, code } = await owner.client.post(`${root}/api-keys`, { name: "Script", scope, expiresAt: inDays(30) });
  expect(code).toBeUndefined();
  return { id: String(data.id), key: String(data.key), use: withToken(String(data.key)) };
}
const refusals = (id: string) => all("SELECT action, result, actor_id, metadata_json FROM audit_events WHERE resource_id = ? AND action = 'api_key.refused'", id);
const contribution = () => f.money(holder, taka(500));

/** Written out here on purpose: opening a route to keys must be a decision that also changes this test. */
const OPEN = [
  "GET /organizations", "GET /organizations/:orgId", "GET /mcp", "DELETE /mcp", "POST /mcp",
  ...[
    "permissions/me", "funds", "funds/:id", "investments", "commitments", "contributions", "payouts", "distributions", "shareholders", "shareholders/:id", "approvals",
    "accounting/accounts", "accounting/periods", "accounting/entries", "accounting/trial-balance", "ownership/classes", "ownership/classes/:id/holdings", "ownership/classes/:id/history",
    "analytics/dashboard", "reports/statements", "reports/shareholders/:id", "audit-logs",
  ].map((path) => `GET /organizations/:orgId/${path}`),
];
const DRAFTS = ["contributions", "withdrawals", "expenses"].map((path) => `POST /organizations/:orgId/${path}`);
const routes = [...new Set(createApp().routes.filter((r) => r.method !== "ALL").map((r) => `${r.method} ${r.path.replace("/api/v1", "")}`))];

describe("which routes a key may use", () => {
  it("refuses every route that is not on the list, even for an owner's key that may draft", async () => {
    const { use } = await newKey(f.asker, "draft");
    expect(routes.length).toBeGreaterThan(100);
    for (const route of [...OPEN, ...DRAFTS]) expect(routes).toContain(route);
    for (const route of routes) {
      const [method = "", path = ""] = route.split(" ");
      const target = path.replace(":orgId", f.o.org).replaceAll(/:\w+/g, "x");
      const { status, code } = await use.call(method, path.startsWith("/.well-known") ? env.APP_URL + target : target, method === "GET" || method === "DELETE" ? undefined : {});
      if ([...OPEN, ...DRAFTS].includes(route)) expect([route, code]).not.toEqual([route, "KEY_NOT_ALLOWED"]);
      else expect([route, status, code]).toEqual([route, 403, "KEY_NOT_ALLOWED"]);
    }
  });

  it("lets a reading key read but not draft, and a drafting key make a request that its owner cannot approve", async () => {
    const reader = await newKey(f.asker);
    expect((await reader.use.get(`${f.o.root}/funds`)).status).toBe(200);
    expect((await reader.use.post(`${f.o.root}/contributions`, contribution())).code).toBe("KEY_NOT_ALLOWED");
    const { use, id } = await newKey(f.asker, "draft");
    const made = await use.post(`${f.o.root}/contributions`, contribution());
    expect(made.status).toBe(200);
    expect((await f.o.decide(f.asker, made.data.id)).code).toBe("SELF_APPROVAL_NOT_ALLOWED");
    const [event] = await all("SELECT metadata_json FROM audit_events WHERE resource_id = ? AND action = 'approval.requested'", made.data.id);
    expect(JSON.parse(String(event?.metadata_json))).toMatchObject({ via: `api_key:${id}` });
    expect((await f.o.decide(f.approver, made.data.id)).data.status).toBe("approved");
  });

  it("leaves out what an applicant wrote, which the owner still sees on the website", async () => {
    const applicant = await signedIn();
    await applicant.client.post("/membership-applications", { slug: f.o.slug, message: "My private story" });
    const { use } = await newKey(f.asker);
    const read = async (from: { get(path: string): Promise<{ text: string }> }) => {
      const { text } = await from.get(`${f.o.root}/approvals`);
      return { text, request: (JSON.parse(text) as { data: { operation: string; payload: object }[] }).data.find((r) => r.operation === "membership_application") };
    };
    expect((await read(f.asker.client)).text).toContain("My private story");
    const byKey = await read(use);
    expect(byKey.request?.payload).toEqual({});
    expect(byKey.text).not.toContain("My private story");
  });

  it("leaves out who owes or paid a club what", async () => {
    const accountId = (await f.o.list(f.approver, "/accounting/accounts")).find((a) => a.code === "4300")?.id;
    const send = async (path: string, body: object) => (await f.send(f.asker, path, body)).data;
    const personId = String((await send("/people", { name: "Secret Child", joinedOn: "2026-01-05" })).id);
    const planId = String((await send("/fee-plans", { name: "Fee", amount: "500", period: "once" })).id);
    await send("/dues/charge", { planId, periodStart: "2026-01-01", dueOn: "2026-01-10", who: { kind: "everyone" } });
    const [due] = await f.o.list(f.approver, "/dues");
    const paid = { method: "cash", reference: "Secret-1" };
    await send("/club-money", { kind: "income", accountId, amount: "100", date: day(), ...paid, description: "Secret gift" });
    const [record] = await approvedMoney();
    await send(`/club-money/${String(record?.id)}/reverse`, { date: day(), reason: "Secret reason" });
    await send("/club-money", { kind: "income", accountId, amount: "100", date: day(), ...paid, reference: "Secret-2", description: "Secret gift" });
    await send("/dues/payments", { personId, receivedOn: day(), ...paid, reference: "Secret-3", lines: [{ dueId: due?.id, amount: "100" }] });
    await send(`/dues/${String(due?.id)}/waive`, { reason: "Secret reason" });
    const { use } = await newKey(f.asker);
    const byKey = await use.get(`${f.o.root}/approvals`);
    const requests = (JSON.parse(byKey.text) as { data: { operation: string; payload: object }[] }).data.filter((r) => /^(due|club)_/.test(r.operation));
    expect(requests.map((r) => [r.operation, r.payload])).toEqual(["club_money_reversal", "club_money", "due_payment", "due_waiver"].map((o) => [o, {}]));
    expect(byKey.text).not.toContain("Secret");
    expect((await f.approver.client.get(`${f.o.root}/approvals`)).text).toContain("Secret Child");

    async function approvedMoney() {
      const waiting = (await f.o.list(f.approver, "/approvals")).find((r) => r.operation === "club_money");
      await f.o.decide(f.approver, waiting?.id);
      return f.o.list(f.approver, "/club-money");
    }
  });

  it("takes a name in any language, but no line breaks or hidden direction marks", async () => {
    const create = async (name: string) => (await f.asker.client.post(`${f.o.root}/api-keys`, { name, scope: "read", expiresAt: inDays(1) })).code;
    for (const name of ["a\nb", "a\u0000b", "a\u2028b", "a\u202eb"]) expect([name, await create(name)]).toEqual([name, "INVALID_INPUT"]);
    expect(await create("র\u200d্যাংক 👨\u200d👩\u200d👧")).toBeUndefined();
  });

  it("counts unknown keys against the caller's address, apart from sign-in", async () => {
    const counted: string[] = [];
    const real = testEnv.AUTH_LIMIT;
    testEnv.AUTH_LIMIT = { limit: ({ key }: { key: string }) => { counted.push(key); return Promise.resolve({ success: counted.length <= 2 }); } };
    try {
      const guess = (key: string) => withToken(key).call("GET", "/organizations", undefined, { "cf-connecting-ip": "2001:db8:1:2::9" });
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await guess(`jvk_guess${String(i)}`)).code);
      expect(codes).toEqual(["INVALID_CREDENTIAL", "INVALID_CREDENTIAL", "TOO_MANY_REQUESTS"]);
      expect(counted).toEqual(Array(3).fill("credential:2001:db8:1:2"));
      await new Client().call("POST", "/auth/login", {}, { "cf-connecting-ip": "2001:db8:1:2::9" });
      expect(counted.at(-1)).toBe("2001:db8:1:2");
      const { key } = await newKey(f.asker);
      expect((await guess(key)).status).toBe(200); // A real key is not slowed down by its neighbours.
    } finally {
      testEnv.AUTH_LIMIT = real;
    }
  });

  it("lists only its own organization, and answers 404 for another one its owner belongs to", async () => {
    const other = await openFund();
    await f.approver.client.post("/membership-applications", { slug: other.o.slug, message: "Please add me" });
    const [application] = await other.o.list(other.approver, "/membership-applications");
    await other.o.decide(other.approver, application?.approvalRequestId);
    expect((await f.approver.client.get(other.o.root)).status).toBe(200);
    const { use, id } = await newKey(f.approver);
    expect((await use.get("/organizations")).data).toMatchObject([{ id: f.o.org }]);
    expect((await use.get(other.o.root)).status).toBe(404);
    expect(await refusals(id)).toHaveLength(1);
  });

  it("never returns an identity number, though its owner may see it", async () => {
    const { data } = await f.send(f.asker, "/shareholders", { kind: "person", legalName: "Private Person", identityNumber: "NID-445566" });
    const path = `${f.o.root}/shareholders/${String(data.id)}`;
    expect((await f.approver.client.get(path)).data.identityNumber).toBe("NID-445566");
    const { use } = await newKey(f.approver);
    const reply = await use.get(path);
    expect(reply.data).toMatchObject({ identityNumber: null, identityNumberHidden: true });
    expect(reply.text).not.toContain("NID-445566");
  });
});

describe("the life of a key", () => {
  it("is shown once, stored as a hash, and listed with its first characters and last use", async () => {
    const { id, key, use } = await newKey(f.asker);
    expect(key).toMatch(/^jvk_[\w-]{43}$/);
    await use.get(`${f.o.root}/funds`);
    const list = await f.o.list(f.asker, "/api-keys");
    expect(list.find((k) => k.id === id)).toMatchObject({ name: "Script", prefix: key.slice(0, 10), scope: "read", status: "active", mine: true, lastUsedAt: expect.any(String) as string });
    expect(JSON.stringify(list)).not.toContain(key);
    for (const table of ["api_keys", "audit_events"]) expect(JSON.stringify(await all(`SELECT * FROM ${table}`))).not.toContain(key);
  });

  it("needs a recent check, a time within a year and a known scope", async () => {
    const person = await f.o.join("owner");
    const create = (body: object) => person.client.post(`${f.o.root}/api-keys`, { name: "Script", scope: "read", expiresAt: inDays(30), ...body });
    expect((await create({ expiresAt: inDays(367) })).code).toBe("INVALID_INPUT");
    expect((await create({ expiresAt: inDays(-1) })).code).toBe("INVALID_INPUT");
    expect((await create({ scope: "admin" })).code).toBe("INVALID_INPUT");
    await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(person.email).run();
    expect((await create({})).code).toBe("STEP_UP_REQUIRED");
  });

  it("stops at once when revoked or expired, and records refused use once a minute", async () => {
    const { id, key, use } = await newKey(f.asker);
    expect((await f.asker.client.post(`${f.o.root}/api-keys/${id}/revoke`)).status).toBe(200);
    for (let i = 0; i < 3; i++) expect(await use.get(`${f.o.root}/funds`)).toMatchObject({ status: 401, code: "INVALID_CREDENTIAL" });
    const events = await refusals(id);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ result: "denied", metadata_json: expect.stringContaining("revoked") as string });
    expect(JSON.stringify(events)).not.toContain(key);
    const old = await newKey(f.asker);
    await env.DB.prepare("UPDATE api_keys SET expires_at = 1 WHERE id = ?").bind(old.id).run();
    expect((await old.use.get(`${f.o.root}/funds`)).status).toBe(401);
    expect((await withToken("jvk_invented").get("/organizations")).status).toBe(401);
  });

  it("lets a member see and stop only their own keys, and an administrator everyone's", async () => {
    const member = await f.o.join();
    const mine = await newKey(member);
    const owners = await newKey(f.asker);
    expect((await f.o.list(member, "/api-keys")).map((k) => k.id)).toEqual([mine.id]);
    expect((await member.client.post(`${f.o.root}/api-keys/${owners.id}/revoke`)).status).toBe(404);
    expect((await f.o.list(f.approver, "/api-keys")).map((k) => k.id)).toEqual(expect.arrayContaining([mine.id, owners.id]));
    expect((await f.approver.client.post(`${f.o.root}/api-keys/${mine.id}/revoke`)).status).toBe(200);
    expect((await mine.use.get("/organizations")).status).toBe(401);
  });

  it("counts requests per key", async () => {
    const [one, two] = [await newKey(f.asker), await newKey(f.asker)];
    keyLimit.keys = [];
    for (const { use } of [one, one, two]) await use.get("/organizations");
    const [first, second, third] = keyLimit.keys;
    expect([first === second, first === third, keyLimit.keys.length]).toEqual([true, false, 3]);
    expect(keyLimit.keys).not.toContain(one.key);
    keyLimit.success = false;
    expect(await one.use.get(`${f.o.root}/funds`)).toMatchObject({ status: 429, code: "TOO_MANY_REQUESTS" });
  });
});

describe("a key never outlives or exceeds its owner", () => {
  it("loses a permission when its owner does", async () => {
    const person = await f.o.join("auditor");
    const { use } = await newKey(person);
    expect((await use.get(`${f.o.root}/audit-logs`)).status).toBe(200);
    const access = await f.approver.client.get(`${f.o.root}/permissions/members/${person.membershipId}`);
    const roles = access.data.roles as unknown as { id: string }[];
    for (const role of roles) expect((await f.approver.client.call("DELETE", `${f.o.root}/permissions/members/${person.membershipId}/roles/${role.id}`)).status).toBe(200);
    expect((await use.get(`${f.o.root}/audit-logs`)).code).toBe("NOT_ALLOWED");
  });

  it("stops while its owner is suspended, and for good when the membership ends", async () => {
    const person = await f.o.join("owner");
    const { use } = await newKey(person);
    const status = (to: string) => f.approver.client.post(`${f.o.root}/memberships/${person.membershipId}/status`, { status: to, reason: "Testing" });
    const works = async () => (await use.get("/organizations")).status;
    expect(await works()).toBe(200);
    await status("suspended");
    expect(await works()).toBe(401);
    await status("active");
    expect(await works()).toBe(200);
    await status("ended");
    expect(await works()).toBe(401);
    // Even if they become a member again, the old key stays dead.
    await env.DB.prepare("UPDATE memberships SET status = 'active' WHERE id = ?").bind(person.membershipId).run();
    expect(await works()).toBe(401);
  });

  it("stops when its owner's account is deactivated", async () => {
    const person = await f.o.join("owner");
    const { use } = await newKey(person);
    await env.DB.prepare("UPDATE users SET status = 'deactivated' WHERE email = ?").bind(person.email).run();
    expect((await use.get("/organizations")).status).toBe(401);
  });

  it("obeys the organization's 2FA rule and suspension", async () => {
    const person = await f.o.join("owner");
    const { use } = await newKey(person);
    await env.DB.prepare("DELETE FROM totp_credentials WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(person.email).run();
    expect((await use.get(`${f.o.root}/funds`)).status).toBe(200);
    const set = (column: string, value: string | number) => env.DB.prepare(`UPDATE organizations SET ${column} = ? WHERE id = ?`).bind(value, f.o.org).run();
    await set("require_mfa", 1);
    expect((await use.get("/organizations")).code).toBe("MFA_SETUP_REQUIRED");
    await set("require_mfa", 0);
    await set("status", "suspended");
    expect((await use.get("/organizations")).code).toBe("ORGANIZATION_SUSPENDED");
    await set("status", "active");
  });
});

describe("bearer and cookies together", () => {
  it("ignores the cookies of a request with a bearer credential", async () => {
    const { client } = await signedIn();
    expect((await client.get("/users/me")).status).toBe(200);
    // An invalid credential is refused. It never falls back to the signed-in browser.
    for (const token of ["jvk_invented", "jvo_invented", "invented"]) expect((await withToken(token, client).get("/users/me")).status).toBe(401);
    const { use } = await newKey(f.asker);
    const both = await withToken((await newKey(f.asker)).key, f.approver.client).get(`${f.o.root}/permissions/me`);
    expect(both.data).toEqual((await use.get(`${f.o.root}/permissions/me`)).data);
  });

  it("still asks a cookie request for the right Origin, whatever else it sends", async () => {
    const { client } = await signedIn();
    const post = (headers: Record<string, string>, without: string[] = []) => client.call("POST", "/notifications/read", undefined, headers, without);
    expect((await post({ origin: "https://evil.example" })).code).toBe("ORIGIN_NOT_ALLOWED");
    expect((await post({}, ["origin"])).code).toBe("ORIGIN_NOT_ALLOWED");
    for (const authorization of ["Basic dGVzdDp0ZXN0", "Bearer", "jvk_x"]) expect((await post({ authorization }, ["origin"])).code).toBe("ORIGIN_NOT_ALLOWED");
    // With a bearer value the Origin is not needed, because the cookies are gone.
    expect((await post({ authorization: "Bearer invented" }, ["origin"])).status).toBe(401);
    expect((await new Client().call("POST", "/auth/logout", undefined, {}, ["origin"])).code).toBe("ORIGIN_NOT_ALLOWED");
  });
});

