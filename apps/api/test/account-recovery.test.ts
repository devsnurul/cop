import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createKey } from "../src/modules/api-access/service";
import type { Access } from "../src/modules/authorization/access";
import { applyDueRecoveries } from "../src/modules/authentication/recovery";
import { randomToken, sha256 } from "../src/platform/crypto";
import { all, Client, newEmail, PASSWORD, tokenFor, withMfa, withToken } from "./client";
import { openOrganization, type Person } from "./organization";

const userId = async (email: string) => String((await all("SELECT id FROM users WHERE email = ?", email))[0]?.id);
const notices = async (email: string) =>
  (await all("SELECT payload_json FROM outbox WHERE topic = 'email.send' ORDER BY created_at, rowid")).map((r) => JSON.parse(String(r.payload_json)) as { to: string; subject: string; text: string }).filter((n) => n.to === email);

/** An API key and a connected AI app of this person, as an attacker would leave them behind. */
async function withConnections(person: Person) {
  const { org, root } = await openOrganization(person);
  const { data } = await person.client.post(`${root}/api-keys`, { name: "Script", scope: "read", expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
  const [id, client, secret, now] = [await userId(person.email), crypto.randomUUID(), randomToken(), Date.now()];
  await env.DB.batch([
    env.DB.prepare("INSERT INTO oauth_clients (id, client_id, name, redirect_uris, created_at) VALUES (?1, ?1, 'Claude', '[]', ?2)").bind(client, now),
    env.DB.prepare(`INSERT INTO oauth_consents (id, client_id, user_id, org_id, scopes, created_at, updated_at) VALUES (?1, ?1, ?2, ?3, '["read"]', ?4, ?4)`).bind(client, id, org, now),
    env.DB.prepare("INSERT INTO oauth_access_tokens (id, client_id, user_id, org_id, scopes, resources, token_hash, created_at, expires_at) VALUES (?1, ?1, ?2, ?3, '[\"read\"]', ?4, ?5, ?6, ?7)")
      .bind(client, id, org, JSON.stringify([`${env.APP_URL}/api/v1/mcp`]), await sha256(secret), now, now + 3_600_000),
  ]);
  const works = async () => [
    (await withToken(String(data.key)).get(root)).status,
    (await withToken(`jvo_${secret}`).post("/mcp", { jsonrpc: "2.0", id: 1, method: "ping" })).status,
  ];
  expect(await works()).toEqual([200, 200]);
  return { id, org, root, works };
}
const lastAudit = async (id: string, action: string) =>
  JSON.parse(String((await all("SELECT metadata_json FROM audit_events WHERE action = ? AND resource_id = ? ORDER BY created_at DESC, rowid DESC", action, id))[0]?.metadata_json)) as object;

let bystander: Awaited<ReturnType<typeof withConnections>>;
let admin: Person;
beforeAll(async () => {
  bystander = await withConnections(await withMfa());
  admin = await withMfa();
  await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) VALUES (?, 1)").bind(await userId(admin.email)).run();
});
let person: Person;
let left: Awaited<ReturnType<typeof withConnections>>;
beforeEach(async () => {
  person = await withMfa();
  left = await withConnections(person);
});
async function expectEnded() {
  expect(await left.works()).toEqual([401, 401]);
  for (const table of ["oauth_consents", "oauth_access_tokens"]) expect(await all(`SELECT 1 FROM ${table} WHERE user_id = ?`, left.id)).toEqual([]);
  expect(await bystander.works()).toEqual([200, 200]);
}

describe("API keys and connected apps end when an account is recovered", () => {
  it("by a password reset", async () => {
    await new Client().post("/auth/password/forgot", { email: person.email });
    expect((await new Client().post("/auth/password/reset", { token: tokenFor(person.email), password: "a brand new password" })).status).toBe(200);
    await expectEnded();
    expect((await notices(person.email)).at(-1)?.text).toMatch(/API keys and connected apps/);
    expect(await lastAudit(left.id, "auth.password_reset")).toMatchObject({ keysAndAppsEnded: true });
  });

  it("by cancelling an email change", async () => {
    await person.client.post("/auth/email-change/request", { email: newEmail() });
    const warning = (await notices(person.email)).at(-1)?.text ?? "";
    const token = decodeURIComponent(/#token=(\S+)/.exec(warning)?.[1] ?? tokenFor(person.email));
    expect((await new Client().post("/auth/email-change/cancel", { token })).status).toBe(200);
    await expectEnded();
    expect((await notices(person.email)).at(-1)?.text).toMatch(/API keys and connected apps/);
    expect(await lastAudit(left.id, "auth.email_change_cancelled")).toMatchObject({ keysAndAppsEnded: true });
  });

  it("by a 2FA reset", async () => {
    await env.DB.prepare("INSERT INTO account_recoveries (id, user_id, status, available_at, created_at) VALUES (?, ?, 'waiting', 1, 1)").bind(crypto.randomUUID(), left.id).run();
    await applyDueRecoveries(env.DB);
    await expectEnded();
    expect((await notices(person.email)).at(-1)?.text).toMatch(/API keys and connected apps/);
    expect(await lastAudit(left.id, "auth.mfa_reset")).toMatchObject({ keysAndAppsEnded: true });
  });

  it("by an administrator who signs the person out, and says how many", async () => {
    const { data } = await admin.client.post(`/platform/users/${left.id}/end-sessions`, { reason: "Stolen laptop" });
    expect(data).toEqual({ done: true, keysEnded: 1, appsEnded: 1 });
    await expectEnded();
    expect(await lastAudit(left.id, "platform.user_signed_out")).toEqual({ reason: "Stolen laptop", keysAndAppsEnded: true });
  });

  it("by deactivation, and they stay ended after the person is active again", async () => {
    for (const status of ["deactivated", "active"]) expect((await admin.client.post(`/platform/users/${left.id}/status`, { status, reason: "Stolen laptop" })).status).toBe(200);
    await expectEnded();
    expect(await lastAudit(left.id, "platform.user_deactivated")).toEqual({ reason: "Stolen laptop", keysAndAppsEnded: true });
    expect(await lastAudit(left.id, "platform.user_reactivated")).toEqual({ reason: "Stolen laptop" });
  });
});

it("keeps keys and apps after an ordinary password change, and says so", async () => {
  expect((await person.client.post("/auth/password/change", { currentPassword: PASSWORD, newPassword: "a brand new password" })).status).toBe(200);
  expect(await left.works()).toEqual([200, 200]);
  expect((await notices(person.email)).at(-1)?.text).toMatch(/API keys and connected apps still work/);
});

it("tells the person when a key is created", async () => {
  const notice = (await notices(person.email)).find((n) => n.subject === "An API key was created");
  const prefix = String((await all("SELECT prefix FROM api_keys WHERE user_id = ?", left.id))[0]?.prefix);
  expect(notice?.text).toContain(`starts with ${prefix} was created for your account in Test`);
  expect(notice?.text).not.toContain("Script");
});

it("creates no key for someone who was signed out while it was being made", async () => {
  const [member] = await all("SELECT id FROM memberships WHERE org_id = ? AND user_id = ?", left.org, left.id);
  const access: Access = { orgId: left.org, userId: left.id, membershipId: String(member?.id), timezone: "Asia/Dhaka", rules: [] };
  const input = { name: "Late", scope: "read" as const, expiresAt: new Date(Date.now() + 86_400_000).toISOString() };
  const create = (id: string) => createKey(env.DB, { requestId: "t", ip: null }, access, { id, email: person.email }, input);
  const [session] = await all("SELECT id FROM sessions WHERE user_id = ?", left.id);
  await create(String(session?.id));
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(left.id).run();
  await expect(create(String(session?.id))).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
  expect(await all("SELECT 1 FROM api_keys WHERE user_id = ? AND name = 'Late'", left.id)).toHaveLength(1);
});
