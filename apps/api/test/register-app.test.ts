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
  await env.DB.batch(["oauth_client_resources", "oauth_clients", "attempt_locks"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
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

const counted = (key: string, n: number) =>
  env.DB.prepare("INSERT INTO attempt_locks (key, failed_count, locked_until, updated_at) VALUES (?1, ?2, ?3, 1)").bind(`register:${key}`, n, Date.now() + HOUR).run();
const counts = async () => Object.fromEntries((await all("SELECT key, failed_count FROM attempt_locks WHERE key LIKE 'register:%'")).map((r) => [String(r.key).slice(9), r.failed_count]));
const from = (ip: string, input: unknown = body()) => register(input, { "cf-connecting-ip": ip });

it("lets one address register 20 apps an hour, even with requests at the same time", async () => {
  // Different addresses of one IPv6 network count as one.
  await counted("2001:db8:1:2", 18);
  const replies = await Promise.all([1, 2, 3, 4].map((i) => from(`2001:db8:1:2::${String(i)}`)));
  expect(replies.map((r) => r.status).sort()).toEqual([201, 201, 429, 429]);
  expect(await count()).toBe(2);
  expect((await from("2001:db8:1:3::1")).status).toBe(201);
  await env.DB.prepare("UPDATE attempt_locks SET locked_until = 1 WHERE key = 'register:2001:db8:1:2'").run();
  expect((await from("2001:db8:1:2::1")).status).toBe(201);
  expect((await counts())["2001:db8:1:2"]).toBe(1);
});

it("lets one IPv6 /48 register 40 apps an hour, whichever of its networks they come from", async () => {
  await counted("2001:db8:1", 39);
  const statuses = [];
  for (const ip of ["2001:db8:1:a::1", "2001:db8:1:b::1", "2001:db8:2:a::1"]) statuses.push((await from(ip)).status);
  expect(statuses).toEqual([201, 429, 201]);
});

it("counts only apps that were really registered", async () => {
  expect((await from("203.0.113.7", { nothing: true })).status).toBe(400);
  expect((await from("203.0.113.7", body({ redirect_uris: ["http://evil.example/x"] }))).status).toBe(400);
  await fill(100);
  expect((await from("203.0.113.7")).status).toBe(503);
  expect(await counts()).toEqual({});
  await env.DB.prepare("DELETE FROM oauth_clients").run();
  expect((await from("203.0.113.7")).status).toBe(201);
  expect(await counts()).toEqual({ "203.0.113.7": 1 });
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
