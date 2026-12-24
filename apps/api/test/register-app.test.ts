import { env } from "cloudflare:workers";
import { beforeEach, expect, it } from "vitest";
import { addressKey } from "../src/platform/limits";
import { all, Client } from "./client";

const body = (more: object = {}) => ({ client_name: "Claude", redirect_uris: ["https://claude.example/cb"], token_endpoint_auth_method: "none", ...more });
const register = (input: unknown = body(), headers: Record<string, string> = {}) => new Client().call("POST", "/auth/oauth2/register", input, headers, ["origin"]);
const count = async () => Number((await all("SELECT COUNT(*) AS n FROM oauth_clients"))[0]?.n);
const HOUR = 3_600_000;
/** Apps that nobody connected, `age` old. */
const fill = (n: number, age = 0) =>
  env.DB.prepare(
    "WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM i WHERE x < ?1) INSERT INTO oauth_clients (id, client_id, redirect_uris, created_at) SELECT 'f' || ?2 || '-' || x, 'f' || ?2 || '-' || x, '[]', ?2 FROM i",
  ).bind(n, Date.now() - age).run();

beforeEach(async () => {
  await env.DB.batch(["oauth_client_resources", "oauth_clients"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

it("keeps at most 100 apps that nobody connected, even with requests at the same time", async () => {
  await fill(98);
  const replies = await Promise.all(Array.from({ length: 6 }, () => register()));
  expect(replies.map((r) => r.status).sort()).toEqual([201, 201, 503, 503, 503, 503]);
  expect(replies.find((r) => r.status === 503)?.text).toContain("temporarily_unavailable");
  expect(await count()).toBe(100);
});

it("does not count connected apps, and makes room again after an hour without waiting for the daily cleanup", async () => {
  await fill(100, HOUR + 1000);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, name, email, created_at, updated_at) VALUES ('u', 'U', 'u@example.com', 1, 1)"),
    env.DB.prepare("INSERT INTO organizations (id, name, slug, timezone, created_at) VALUES ('o', 'O', 'o', 'Asia/Dhaka', 1)"),
    env.DB.prepare("INSERT INTO oauth_consents (id, client_id, user_id, org_id, scopes, created_at, updated_at) SELECT 'c', client_id, 'u', 'o', '[]', 1, 1 FROM oauth_clients LIMIT 1"),
  ]);
  expect((await register()).status).toBe(201);
  expect(await count()).toBe(2); // The connected one and the new one.
});

it("lets one address register 20 apps an hour, so it can't use up everyone's room", async () => {
  // Different addresses of one IPv6 network count as one.
  const from = (i: number) => register(body(), { "cf-connecting-ip": `2001:db8:1:2::${i.toString(16)}` });
  await env.DB.prepare("INSERT INTO attempt_locks (key, failed_count, locked_until, updated_at) VALUES ('register:2001:db8:1:2', 18, ?, 1)").bind(Date.now() + HOUR).run();
  const statuses = [];
  for (let i = 1; i <= 4; i++) statuses.push((await from(i)).status);
  expect(statuses).toEqual([201, 201, 429, 429]);
  expect((await register(body(), { "cf-connecting-ip": "2001:db8:1:3::1" })).status).toBe(201);
  await env.DB.prepare("UPDATE attempt_locks SET locked_until = 1 WHERE key = 'register:2001:db8:1:2'").run();
  expect((await from(1)).status).toBe(201);
  expect((await all("SELECT failed_count FROM attempt_locks WHERE key = 'register:2001:db8:1:2'"))[0]?.failed_count).toBe(1);
});

it("counts an IPv6 network as one address", () => {
  expect(["2001:db8:1:2:3:4:5:6", "2001:db8:1:2::9", "2001:db8::1", "2001:db8:0:0:7::", "::1", "203.0.113.7"].map(addressKey)).toEqual([
    "2001:db8:1:2", "2001:db8:1:2", "2001:db8:0:0", "2001:db8:0:0", "0:0:0:0", "203.0.113.7",
  ]);
});

it("takes only a small JSON body with few, short addresses", async () => {
  const long = (n: number) => `https://claude.example/${"a".repeat(n - 23)}`;
  expect((await register(body({ redirect_uris: Array.from({ length: 5 }, (_, i) => `${long(199)}${String(i)}`) }))).status).toBe(201);
  expect((await register(body({ redirect_uris: Array.from({ length: 6 }, (_, i) => `https://claude.example/${String(i)}`) }))).status).toBe(400);
  expect((await register(body({ redirect_uris: [long(201)] }))).status).toBe(400);
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x"]) expect([type, (await register(body(), { "content-type": type })).status]).toEqual([type, 400]);
  const big = body({ client_name: "Claude", padding: "x".repeat(20_000) });
  for (const type of ["application/json", "multipart/form-data; boundary=x"]) {
    for (const path of ["register", "token", "revoke"]) {
      expect([type, path, (await new Client().call("POST", `/auth/oauth2/${path}`, big, { "content-type": type }, ["origin"])).status]).toEqual([type, path, 413]);
    }
  }
});
