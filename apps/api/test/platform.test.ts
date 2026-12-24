import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { PLATFORM_EVENTS } from "../src/modules/platform-administration/service";
import { checkIntegrity } from "../src/platform/integrity";
import { all, Client, signedIn, withMfa } from "./client";
import { day, openFund, taka } from "./fund";
import { openOrganization } from "./organization";

type User = { client: Client; email: string; id: string };
const reason = "Asked by email";
const userId = async (email: string) => String((await all("SELECT id FROM users WHERE email = ?", email))[0]?.id);
const makeOld = (id: string) => env.DB.prepare("UPDATE sessions SET created_at = 1, verified_at = NULL WHERE user_id = ?").bind(id).run();
/** Without 2FA, which nobody has to use. */
async function user(): Promise<User> {
  const { client, email } = await signedIn();
  return { client, email, id: await userId(email) };
}
async function administrator(): Promise<User> {
  const person = await user();
  await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) VALUES (?, ?)").bind(person.id, Date.now()).run();
  return person;
}
const rows = (reply: { data: unknown }) => reply.data as Record<string, unknown>[];
const cursorOf = (reply: { text: string }) => (JSON.parse(reply.text) as { meta: { nextCursor: string | null } }).meta.nextCursor;
const platformRoutes = () =>
  Object.entries(createApp().getOpenAPI31Document({ openapi: "3.1.0", info: { title: "t", version: "1" } }).paths ?? {}).flatMap(([path, methods]) =>
    path.startsWith("/api/v1/platform/") ? Object.keys(methods).map((method) => [method.toUpperCase(), path.replace("/api/v1", "")] as const) : [],
  );
const plan = (limits: object, more: object = {}) => ({ name: "Small", limits: { members: 100, funds: 100, storageBytes: 1_000_000, ...limits }, active: true, price: null, reason, ...more });

let admin: User;
beforeEach(async () => {
  await env.DB.prepare("DELETE FROM platform_admins").run();
  admin = await administrator();
});

describe("who may use it", () => {
  it("answers 404 to everyone else on every address, even without a recent check", async () => {
    const routes = platformRoutes();
    expect(routes.length).toBeGreaterThan(20);
    const [outsider, owner] = [await user(), await withMfa()];
    await openOrganization(owner);
    await makeOld(outsider.id);
    for (const [method, path] of routes) {
      const target = path.replaceAll(/\{\w+\}/g, "x");
      for (const { client } of [outsider, owner]) {
        const reply = await client.call(method, target, method === "GET" ? undefined : {});
        expect([method, path, reply.status, reply.code]).toEqual([method, path, 404, "NOT_FOUND"]);
      }
      expect((await new Client().call(method, target, method === "GET" ? undefined : {})).status).toBe(401);
    }
  });

  it("needs a recent check for every change, but not to read", async () => {
    await makeOld(admin.id);
    for (const [method, path] of platformRoutes()) {
      const reply = await admin.client.call(method, path.replaceAll(/\{\w+\}/g, "xx"), method === "GET" ? undefined : {});
      if (method === "GET") expect([path, reply.code === undefined || reply.code === "NOT_FOUND"]).toEqual([path, true]);
      else expect([path, reply.code]).toEqual([path, "STEP_UP_REQUIRED"]);
    }
  });

  it("is shown in the profile", async () => {
    expect((await admin.client.get("/users/me")).data.platformAdmin).toBe(true);
    expect((await (await user()).client.get("/users/me")).data.platformAdmin).toBe(false);
  });
});

it("never returns an organization's money, documents or identity details", async () => {
  const f = await openFund();
  await f.send(f.asker, "/shareholders", { kind: "person", legalName: "Hidden Holder", identityNumber: "NID-998877" });
  const holder = await f.holder("Secret Shareholder");
  await f.must("/contributions", f.money(holder, taka(76543), { receivedOn: day() }));
  const form = new FormData();
  form.set("kind", "organization");
  form.set("title", "Private Deed");
  form.set("file", new File(["%PDF-1.4 x"], "deed-file.pdf"));
  expect((await f.asker.client.post(`${f.o.root}/documents`, form)).status).toBe(200);
  await admin.client.post(`/platform/organizations/${f.o.org}/status`, { status: "active", reason });
  await checkIntegrity(env.DB);
  const texts = [];
  for (const [method, path] of platformRoutes()) {
    if (method !== "GET") continue;
    const id = path.includes("/users/") ? await userId(f.asker.email) : f.o.org;
    const reply = await admin.client.get(path.replace("{id}", id));
    expect([path, reply.status]).toEqual([path, 200]);
    texts.push(reply.text);
  }
  const text = texts.join("\n");
  for (const secret of ["Hidden Holder", "NID-998877", "Secret Shareholder", "7654300", "Private Deed", "deed-file", "contribution", "payload", "Growth", "REF-"]) expect(text).not.toContain(secret);
  expect((await admin.client.get(f.o.root)).status).toBe(404);
  expect((await admin.client.get(`/platform/organizations/${f.o.org}`)).data).toMatchObject({ documents: 1, usage: { members: 2, funds: 1, storageBytes: 10 }, planKey: "free", plan: { key: "free" } });
});

describe("overview", () => {
  it("shows trends, delivery trouble and the last daily check", async () => {
    await env.DB.prepare("INSERT INTO outbox (id, topic, payload_json, status, available_at, created_at) VALUES (?, 'x', '{}', 'sent', 1, ?)").bind(crypto.randomUUID(), Date.now() - 2 * 3_600_000).run();
    await checkIntegrity(env.DB);
    const { data } = await admin.client.get("/platform/overview");
    const { signUps, activeUsers, integrity } = data as unknown as Record<"signUps" | "activeUsers", { day: string; count: number }[]> & { integrity: { problems: unknown[] } };
    expect(signUps).toHaveLength(30);
    expect(signUps.at(-1)).toMatchObject({ day: new Date().toISOString().slice(0, 10) });
    expect(signUps.at(-1)?.count).toBeGreaterThan(0);
    expect(activeUsers.at(-1)?.count).toBeGreaterThan(0);
    expect(Number(data.messagesFailed)).toBeGreaterThan(0);
    expect(Number(data.databaseBytes)).toBeGreaterThan(0);
    expect(integrity.problems).toEqual([]);
  });
});

describe("organizations", () => {
  it("searches, filters and pages without repeating or missing one", async () => {
    const owner = await withMfa();
    const mark = crypto.randomUUID().slice(0, 8);
    const ids = [];
    for (const n of [1, 2, 3]) ids.push((await openOrganization(owner, `Find ${mark} ${n}`)).org);
    // The same time for all, so the ID decides the order.
    await env.DB.prepare("UPDATE organizations SET created_at = 5000 WHERE name LIKE ?").bind(`%${mark}%`).run();
    const path = `/platform/organizations?search=${mark.toUpperCase()}&limit=2`;
    const first = await admin.client.get(path);
    const second = await admin.client.get(`${path}&cursor=${cursorOf(first)}`);
    expect([...rows(first), ...rows(second)].map((o) => String(o.id)).sort()).toEqual([...ids].sort());
    expect([rows(first).length, cursorOf(second)]).toEqual([2, null]);
    await admin.client.post(`/platform/organizations/${ids[0]}/status`, { status: "suspended", reason });
    expect(rows(await admin.client.get(`/platform/organizations?search=${mark}&status=suspended`)).map((o) => o.id)).toEqual([ids[0]]);
    expect(rows(await admin.client.get("/platform/organizations?search=%25"))).toEqual([]);
    expect(rows(await admin.client.get(`/platform/organizations?search=${mark}&plan=other`))).toEqual([]);
    expect((await admin.client.get("/platform/organizations?cursor=1%27")).code).toBe("INVALID_INPUT");
    expect((await admin.client.get("/platform/organizations?limit=101")).code).toBe("INVALID_INPUT");
  });
});

describe("users", () => {
  it("shows a user, and stops and restores them", async () => {
    const owner = await withMfa();
    const { org } = await openOrganization(owner, "Theirs");
    const id = await userId(owner.email);
    expect(rows(await admin.client.get(`/platform/users?search=${owner.email.toUpperCase()}`))).toMatchObject([{ id, mfaEnabled: true, platformAdmin: false, organizations: 1 }]);
    const details = await admin.client.get(`/platform/users/${id}`);
    expect(details.data).toMatchObject({ signInMethods: ["password"], organizations: [{ id: org, membershipStatus: "active", roles: ["Owner"] }] });
    expect((details.data.sessions as unknown as unknown[]).length).toBe(1);
    expect(details.text).not.toContain("token");
    const set = (status: string) => admin.client.post(`/platform/users/${id}/status`, { status, reason });
    expect((await admin.client.post(`/platform/users/${id}/status`, { status: "deactivated" })).code).toBe("INVALID_INPUT");
    expect((await set("deactivated")).status).toBe(200);
    expect((await owner.client.get("/users/me")).status).toBe(401);
    expect((await new Client().login(owner.email)).code).toBe("ACCOUNT_DEACTIVATED");
    expect((await set("active")).status).toBe(200);
    const back = new Client();
    expect((await back.login(owner.email)).status).toBe(200);
    expect((await admin.client.post(`/platform/users/${id}/end-sessions`, { reason })).status).toBe(200);
    expect((await back.get("/users/me")).status).toBe(401);
    expect(await all("SELECT action, json_extract(metadata_json, '$.reason') AS reason FROM audit_events WHERE actor_id = ? AND resource_id = ? ORDER BY created_at, rowid", admin.id, id)).toEqual(
      ["platform.user_deactivated", "platform.user_reactivated", "platform.user_signed_out"].map((action) => ({ action, reason })),
    );
    expect((await admin.client.get("/platform/users/missing")).status).toBe(404);
  });

  it("never leaves the platform without an active administrator", async () => {
    const remove = (by: User, id: string) => by.client.post(`/platform/administrators/${id}/remove`, { reason });
    const deactivate = (by: User, id: string) => by.client.post(`/platform/users/${id}/status`, { status: "deactivated", reason });
    const left = () => all("SELECT 1 FROM platform_admins a JOIN users u ON u.id = a.user_id WHERE u.status = 'active'");
    expect((await deactivate(admin, admin.id)).code).toBe("OWN_RECORD");
    expect((await remove(admin, admin.id)).code).toBe("LAST_ADMINISTRATOR");
    const second = await user();
    expect((await admin.client.post("/platform/administrators", { userId: second.id, reason })).status).toBe(200);
    expect((await admin.client.post("/platform/administrators", { userId: second.id, reason })).code).toBe("ALREADY_ADMINISTRATOR");
    expect(rows(await second.client.get("/platform/administrators"))).toHaveLength(2);
    await Promise.all([deactivate(admin, second.id), deactivate(second, admin.id)]);
    expect(await left()).toHaveLength(1);

    await env.DB.prepare("DELETE FROM platform_admins").run();
    const [a, b] = [await administrator(), await administrator()];
    await Promise.all([remove(a, b.id), remove(b, a.id)]);
    expect(await left()).toHaveLength(1);
    // A deactivated administrator does not count.
    const [c] = [await administrator()];
    await env.DB.prepare("UPDATE users SET status = 'deactivated' WHERE id IN (?, ?)").bind(a.id, b.id).run();
    expect((await remove(c, c.id)).code).toBe("LAST_ADMINISTRATOR");
  });
});

describe("platform log", () => {
  it("shows administrators' actions and account events, never an organization's own", async () => {
    const owner = await withMfa();
    const o = await openOrganization(owner);
    await owner.client.post(`${o.root}/announcements`, { title: "Private news", body: "For members" });
    await admin.client.post(`/platform/organizations/${o.org}/status`, { status: "suspended", reason });
    const get = async (query: string) => rows(await admin.client.get(`/platform/audit-logs?${query}`));
    expect(await get(`organizationId=${o.org}`)).toMatchObject([{ action: "organization.suspended", actorId: admin.id, organizationId: o.org, metadata: { reason } }]);
    expect((await get(`actorId=${await userId(owner.email)}&action=auth.mfa`)).map((e) => e.action)).toEqual(["auth.mfa_enabled"]);
    expect(await get("to=2020-01-01T00:00:00Z")).toEqual([]);
    const first = await admin.client.get("/platform/audit-logs?limit=1");
    const second = await admin.client.get(`/platform/audit-logs?limit=1&cursor=${cursorOf(first)}`);
    expect(rows(first)[0]?.id).not.toBe(rows(second)[0]?.id);
    const query = `EXPLAIN QUERY PLAN SELECT * FROM audit_events WHERE ${PLATFORM_EVENTS} AND (created_at, id) < (1, 'a') ORDER BY created_at DESC, id DESC`;
    expect((await all(query)).map((p) => p.detail).join()).toContain("audit_events_platform");
  });
});

describe("announcements", () => {
  it("shows them to everyone or one organization, between their dates", async () => {
    const [member, outsider] = [await withMfa(), await user()];
    const o = await openOrganization(member);
    const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
    const send = (body: object) => admin.client.post("/platform/announcements", { body: "Details", endsAt: at(60), ...body });
    const everyone = await send({ title: "For everyone" });
    await send({ title: "For one", organizationId: o.org });
    await send({ title: "Later", startsAt: at(30) });
    expect((await send({ title: "Backwards", startsAt: at(90) })).code).toBe("INVALID_INPUT");
    expect((await send({ title: "Nobody", organizationId: "missing" })).status).toBe(404);
    const titles = async (client: Client) => rows(await client.get("/announcements")).map((a) => a.title).sort();
    expect(await titles(member.client)).toEqual(["For everyone", "For one"]);
    expect(await titles(outsider.client)).toEqual(["For everyone"]);
    expect((await admin.client.post(`/platform/announcements/${String(everyone.data.id)}/end`)).status).toBe(200);
    expect(await titles(member.client)).toEqual(["For one"]);
    expect(rows(await admin.client.get("/platform/announcements"))).toHaveLength(3);
  });
});

describe("plans", () => {
  it("gives every organization the free plan, and only administrators change it", async () => {
    const owner = await withMfa();
    const { org } = await openOrganization(owner);
    expect(await all("SELECT DISTINCT plan_key FROM organizations WHERE id = ?", org)).toEqual([{ plan_key: "free" }]);
    const key = `p-${crypto.randomUUID().slice(0, 8)}`;
    expect((await admin.client.call("PUT", `/platform/plans/${key}`, plan({}, { price: "50000" }))).status).toBe(200);
    expect(rows(await admin.client.get("/platform/plans")).find((p) => p.key === key)).toMatchObject({ price: "50000", organizations: 0, limits: { members: 100 } });
    const change = (planKey: string) => admin.client.post(`/platform/organizations/${org}/plan`, { planKey, reason });
    expect((await change("missing")).code).toBe("UNKNOWN_PLAN");
    expect((await change(key)).status).toBe(200);
    expect((await admin.client.get(`/platform/organizations/${org}`)).data).toMatchObject({ planKey: key });
    await admin.client.call("PUT", `/platform/plans/${key}`, plan({}, { active: false }));
    await change("free");
    expect((await change(key)).code).toBe("UNKNOWN_PLAN");
    expect((await admin.client.call("PUT", "/platform/plans/free", plan({}, { active: false }))).code).toBe("DEFAULT_PLAN");
    expect((await admin.client.call("PUT", "/platform/plans/free", plan({ members: 0 }))).code).toBe("INVALID_INPUT");
  });

  async function limited(o: { org: string }, limits: object) {
    const key = `p-${crypto.randomUUID().slice(0, 8)}`;
    await admin.client.call("PUT", `/platform/plans/${key}`, plan(limits));
    expect((await admin.client.post(`/platform/organizations/${o.org}/plan`, { planKey: key, reason })).status).toBe(200);
  }

  it("holds the member limit for approvals, links and reactivation, also at the same moment", async () => {
    const owner = await withMfa();
    const o = await openOrganization(owner);
    const second = await o.join();
    await limited(o, { members: 3 });
    const applicants = [await user(), await user()];
    for (const a of applicants) await a.client.post("/membership-applications", { slug: o.slug, message: "Please" });
    const requests = (await o.list(owner, "/membership-applications")).map((a) => a.approvalRequestId);
    const results = await Promise.all(requests.map((id) => o.decide(owner, id)));
    expect(results.map((r) => r.code ?? "ok").sort()).toEqual(["PLAN_LIMIT_REACHED", "ok"]);
    // The refused one can still be approved later.
    expect(await o.list(owner, "/membership-applications")).toHaveLength(1);
    const link = await owner.client.post(`${o.root}/invitations`, { expiresAt: new Date(Date.now() + 3_600_000).toISOString() });
    const token = String(link.data.url).split("#token=")[1];
    const guest = await user();
    expect((await guest.client.post("/invitations/accept", { token })).code).toBe("PLAN_LIMIT_REACHED");
    const set = (status: string) => owner.client.post(`${o.root}/memberships/${second.membershipId}/status`, { status, reason });
    await set("suspended");
    expect((await guest.client.post("/invitations/accept", { token })).status).toBe(200);
    expect((await set("active")).code).toBe("PLAN_LIMIT_REACHED");
  });

  it("holds the fund and storage limits at the same moment", async () => {
    const owner = await withMfa();
    const o = await openOrganization(owner);
    await owner.client.post(`${o.root}/accounting/setup`, { startDate: "2020-01-01", endDate: "2039-12-31" });
    await limited(o, { funds: 1, storageBytes: 15 });
    const funds = await Promise.all(["A1", "B1"].map((name) => owner.client.post(`${o.root}/funds`, { name, ownershipMode: "dynamic" })));
    expect(funds.map((r) => r.code ?? "ok").sort()).toEqual(["PLAN_LIMIT_REACHED", "ok"]);
    const upload = () => {
      const form = new FormData();
      form.set("kind", "organization");
      form.set("title", "Deed");
      form.set("file", new File(["%PDF-1.4 x"], "deed.pdf"));
      return owner.client.post(`${o.root}/documents`, form);
    };
    const files = await Promise.all([upload(), upload()]);
    expect(files.map((r) => r.code ?? "ok").sort()).toEqual(["PLAN_LIMIT_REACHED", "ok"]);
    expect(await all("SELECT 1 FROM documents WHERE org_id = ?", o.org)).toHaveLength(1);
  });
});
