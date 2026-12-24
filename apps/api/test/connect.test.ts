import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { cleanUp } from "../src/platform/cleanup";
import { randomToken, sha256, toBase64url } from "../src/platform/crypto";
import { all, Client, signedIn, withMfa, withToken } from "./client";
import { openOrganization, type Person } from "./organization";

const REDIRECT = "https://claude.example/callback";
const MCP = `${env.APP_URL}/api/v1/mcp`;
let owner: Person;
let o: Awaited<ReturnType<typeof openOrganization>>;
beforeAll(async () => {
  owner = await withMfa();
  o = await openOrganization(owner);
});

/** The AI app: no cookies and no Origin. */
const app = (path: string, body: unknown) => new Client().call("POST", `/auth/oauth2/${path}`, body, {}, ["origin"]);
const json = (reply: { text: string }) => JSON.parse(reply.text) as Record<string, string>;

async function register(more: object = {}) {
  const reply = await app("register", { client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], ...more });
  expect(reply.status).toBe(201);
  return String(json(reply).client_id);
}
/** Opens the address an app sends a person to. Returns what the /connect page gets. */
async function open(browser: Client, clientId: string, more: Record<string, string> = {}) {
  const verifier = randomToken();
  const params = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: toBase64url(await sha256(verifier)), code_challenge_method: "S256", state: "s-1", scope: "read draft", resource: MCP, ...more });
  const reply = await browser.get(`/auth/oauth2/authorize?${params.toString()}`);
  const location = new URL(reply.headers.get("location") ?? "http://none");
  return { verifier, location, query: location.search.slice(1) };
}
async function connect(person: Person, scope: "read" | "draft" = "read", org = o.org) {
  const clientId = await register();
  const { query, verifier } = await open(person.client, clientId);
  const decided = await person.client.post("/auth/connect/decide", { accept: true, query, organizationId: org, scope });
  expect(decided.code).toBeUndefined();
  const code = new URL(String(decided.data.url)).searchParams.get("code") ?? "";
  const token = (body: object) => app("token", new URLSearchParams({ client_id: clientId, ...body }));
  const exchange = (more: object = {}) => token({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: REDIRECT, ...more });
  return { clientId, code, token, exchange };
}
const list = (token: string) => withToken(token).post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" });
const tools = (reply: { text: string }) => ((JSON.parse(reply.text) as { result: { tools: { name: string }[] } }).result.tools).map((t) => t.name);

describe("discovery", () => {
  it("says where to sign in, from APP_URL", async () => {
    const client = new Client();
    const resource = await client.get(`${env.APP_URL}/.well-known/oauth-protected-resource/api/v1/mcp`);
    expect(JSON.parse(resource.text)).toMatchObject({ resource: MCP, authorization_servers: [`${env.APP_URL}/api/v1/auth`], scopes_supported: ["read", "draft"] });
    const server = await client.get(`${env.APP_URL}/.well-known/oauth-authorization-server/api/v1/auth`);
    expect(JSON.parse(server.text)).toMatchObject({
      issuer: `${env.APP_URL}/api/v1/auth`, authorization_endpoint: `${env.APP_URL}/api/v1/auth/oauth2/authorize`, token_endpoint: `${env.APP_URL}/api/v1/auth/oauth2/token`,
      registration_endpoint: `${env.APP_URL}/api/v1/auth/oauth2/register`, code_challenge_methods_supported: ["S256"],
    });
    expect(server.text).not.toMatch(/introspect|dpop/);
  });

  it("exposes nothing else of the library", async () => {
    for (const path of ["introspect", "userinfo", "create-client", "get-clients", "consent", "continue", "update-client", "delete-client", "end-session"]) {
      for (const method of ["GET", "POST"]) expect([path, (await owner.client.call(method, `/auth/oauth2/${path}`, method === "POST" ? {} : undefined)).status]).toEqual([path, 404]);
    }
  });
});

describe("registering an app", () => {
  it("drops addresses this server would otherwise call, and refuses signed-key sign-in", async () => {
    const id = await register({ jwks_uri: "https://evil.example/keys", backchannel_logout_uri: "https://evil.example/out", logo_uri: "https://evil.example/x.png", client_name: "Cla\u0000ude" });
    const [row] = await all("SELECT * FROM oauth_clients WHERE client_id = ?", id);
    expect(row).toMatchObject({ name: "Claude", jwks_uri: null });
    expect(JSON.stringify(row)).not.toContain("evil.example");
    expect((await app("register", { redirect_uris: [REDIRECT], token_endpoint_auth_method: "private_key_jwt", jwks_uri: "https://evil.example/keys" })).status).toBe(400);
    expect((await app("register", { redirect_uris: ["http://evil.example/x"], token_endpoint_auth_method: "none" })).status).toBe(400);
    expect((await app("register", { redirect_uris: ["http://127.0.0.1:5555/callback"], token_endpoint_auth_method: "none" })).status).toBe(201);
  });
});

describe("connecting", () => {
  it("shows the app, the organizations and the scope, then gives access to one organization", async () => {
    const clientId = await register();
    const { location, query } = await open(owner.client, clientId);
    expect(location.origin + location.pathname).toBe(`${env.APP_URL}/connect`);
    expect((await owner.client.post("/auth/connect/view", { query })).data).toMatchObject({ appName: "Claude", redirectHost: "claude.example", scopes: ["read", "draft"], organizations: [{ id: o.org }] });

    const { exchange } = await connect(owner);
    const tokens = json(await exchange());
    expect(tokens).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    expect(tokens.access_token).toMatch(/^jvo_/);
    expect(tools(await list(tokens.access_token ?? ""))).not.toContain("draft_expense");
    const stored = JSON.stringify([await all("SELECT * FROM oauth_access_tokens"), await all("SELECT * FROM oauth_refresh_tokens")]);
    for (const token of [tokens.access_token, tokens.refresh_token]) expect(stored).not.toContain(token?.slice(4));
    const apps = await o.list(owner, "/connected-apps");
    expect(apps).toMatchObject([{ appName: "Claude", scope: "read", mine: true }]);
    expect((await all("SELECT metadata_json FROM audit_events WHERE action = 'connected_app.connected' AND org_id = ?", o.org))[0]?.metadata_json).toContain("Claude");
  });

  it("shows the scheme of an address that is not a website, so it can't pass for one", async () => {
    for (const [uri, shown] of [
      ["web+evil://claude.ai/cb", "web+evil://claude.ai"], ["evil://localhost/cb", "evil://localhost"], ["com.example.app:/cb", "com.example.app:"],
      ["http://localhost:5555/cb", "localhost:5555"], ["https://claude.ai/cb", "claude.ai"],
    ] as const) {
      const { query } = await open(owner.client, await register({ redirect_uris: [uri] }), { redirect_uri: uri });
      expect((await owner.client.post("/auth/connect/view", { query })).data.redirectHost).toBe(shown);
    }
  });

  it("never sends someone to the app's address before a decision, not even with an error", async () => {
    const clientId = await register();
    for (const bad of [{ scope: "everything" }, { code_challenge_method: "plain" }, { code_challenge: "" }, { resource: "https://other.example" }, { response_type: "token" }, { claims: "{}" }]) {
      for (const browser of [new Client(), owner.client]) {
        const { location } = await open(browser, clientId, bad);
        expect([bad, location.origin + location.pathname, location.searchParams.get("request_error")]).toEqual([bad, `${env.APP_URL}/connect`, expect.stringMatching(/^[a-z_]+$/)]);
      }
    }
    expect((await open(new Client(), "unknown")).location.search).toBe("?request_error=invalid_client");
  });

  it("tells the person that an app was connected", async () => {
    const person = await withMfa();
    const mine = await openOrganization(person, "Savers");
    await connect(person, "read", mine.org);
    const sent = (await all("SELECT payload_json FROM outbox WHERE topic = 'email.send'")).map((r) => JSON.parse(String(r.payload_json)) as { to: string; subject: string; text: string });
    expect(sent.find((n) => n.to === person.email && n.subject === "An app was connected")?.text).toMatch(/An app was connected to your account in Savers/);
    expect(JSON.stringify(sent)).not.toContain("Claude"); // The app chose its name, and mail programs turn some names into links.
  });

  it("connects nothing for someone who was signed out while they decided", async () => {
    const person = await withMfa();
    const mine = await openOrganization(person);
    const clientId = await register();
    const { query } = await open(person.client, clientId);
    // A recovery that ends just before the library saves the connection.
    await env.DB.prepare("CREATE TRIGGER test_recovery AFTER INSERT ON oauth_consents BEGIN DELETE FROM sessions WHERE user_id = NEW.user_id; END").run();
    try {
      const decided = await person.client.post("/auth/connect/decide", { accept: true, query, organizationId: mine.org, scope: "read" });
      expect([decided.code, decided.text.includes("code=")]).toEqual(["UNAUTHENTICATED", false]);
    } finally {
      await env.DB.prepare("DROP TRIGGER test_recovery").run();
    }
    expect(await all("SELECT 1 FROM oauth_consents WHERE client_id = ?", clientId)).toEqual([]);
  });

  it("asks again every time, whatever the app sends, and never gives a code without a decision", async () => {
    const { clientId } = await connect(owner);
    for (const prompt of ["none", "login", ""]) {
      const { location } = await open(owner.client, clientId, { prompt });
      expect([prompt, location.pathname, location.searchParams.get("code")]).toEqual([prompt, "/connect", null]);
    }
    // Someone who is not signed in gets the same page, which asks them to sign in first.
    expect((await open(new Client(), clientId)).location.pathname).toBe("/connect");
  });

  it("refuses a changed request, a denied one, another organization and an old check", async () => {
    const clientId = await register();
    const { query } = await open(owner.client, clientId, { scope: "read" });
    const decide = (person: { client: Client }, body: object) => person.client.post("/auth/connect/decide", { accept: true, query, organizationId: o.org, scope: "read", ...body });
    expect((await decide(owner, { query: query.replace("scope=read", "scope=draft") })).code).toBe("INVALID_LINK");
    expect((await decide(owner, { scope: "draft" })).code).toBe("SCOPE_NOT_ASKED");
    const denied = new URL(String((await decide(owner, { accept: false })).data.url));
    expect([denied.origin + denied.pathname, denied.searchParams.get("error")]).toEqual([REDIRECT, "access_denied"]);
    const stranger = await signedIn();
    expect((await decide(stranger, {})).code).toBe("NOT_FOUND");
    await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(stranger.email).run();
    expect((await decide(stranger, {})).code).toBe("STEP_UP_REQUIRED");
    expect(await all("SELECT 1 FROM oauth_consents WHERE client_id = ?", clientId)).toHaveLength(0);
  });

  it("obeys the organization's 2FA rule", async () => {
    const person = await withMfa();
    const strict = await openOrganization(person);
    const { exchange } = await connect(person, "read", strict.org);
    const token = json(await exchange()).access_token ?? "";
    await env.DB.prepare("UPDATE organizations SET require_mfa = 1 WHERE id = ?").bind(strict.org).run();
    expect((await list(token)).status).toBe(200);
    await env.DB.prepare("DELETE FROM totp_credentials WHERE user_id = (SELECT id FROM users WHERE email = ?)").bind(person.email).run();
    expect((await list(token)).code).toBe("MFA_SETUP_REQUIRED");
    const { query } = await open(person.client, await register());
    expect((await person.client.post("/auth/connect/decide", { accept: true, query, organizationId: strict.org, scope: "read" })).code).toBe("MFA_SETUP_REQUIRED");
  });
});

describe("tokens", () => {
  it("need the right PKCE secret and address, and a code works once", async () => {
    const wrong = await connect(owner);
    expect((await wrong.exchange({ code_verifier: randomToken() })).status).toBeGreaterThanOrEqual(400);
    const elsewhere = await connect(owner);
    expect((await elsewhere.exchange({ redirect_uri: "https://claude.example/other" })).status).toBeGreaterThanOrEqual(400);
    const { exchange } = await connect(owner);
    const token = json(await exchange()).access_token ?? "";
    expect((await list(token)).status).toBe(200);
    expect((await exchange()).status).toBeGreaterThanOrEqual(400);
    // Using a code twice looks like theft, so what it gave stops too.
    expect((await list(token)).status).toBe(401);
  });

  it("are for the MCP address only", async () => {
    const { exchange } = await connect(owner, "draft");
    const token = json(await exchange()).access_token ?? "";
    expect(tools(await list(token))).toContain("draft_expense");
    for (const path of ["/organizations", `/organizations/${o.org}/funds`, "/users/me"]) expect((await withToken(token).get(path)).status).toBe(401);
    await env.DB.prepare(`UPDATE oauth_access_tokens SET resources = '["https://other.example"]'`).run();
    expect((await list(token)).status).toBe(401);
  });

  it("can be renewed, and stop at once when the app is disconnected", async () => {
    const { clientId, token, exchange } = await connect(owner);
    const first = json(await exchange());
    const renewed = json(await token({ grant_type: "refresh_token", refresh_token: first.refresh_token }));
    expect((await list(renewed.access_token ?? "")).status).toBe(200);
    const [consent] = await all("SELECT id FROM oauth_consents WHERE client_id = ?", clientId);
    const member = await o.join();
    expect((await member.client.post(`${o.root}/connected-apps/${String(consent?.id)}/revoke`)).status).toBe(404);
    expect((await owner.client.post(`${o.root}/connected-apps/${String(consent?.id)}/revoke`)).status).toBe(200);
    expect((await list(renewed.access_token ?? "")).status).toBe(401);
    expect((await token({ grant_type: "refresh_token", refresh_token: renewed.refresh_token })).status).toBeGreaterThanOrEqual(400);
  });

  it("stop when the owner's membership ends", async () => {
    const person = await o.join("owner");
    const { clientId, exchange } = await connect(person);
    const token = json(await exchange()).access_token ?? "";
    expect((await list(token)).status).toBe(200);
    await owner.client.post(`${o.root}/memberships/${person.membershipId}/status`, { status: "ended", reason: "Left" });
    expect((await list(token)).status).toBe(401);
    for (const table of ["oauth_consents", "oauth_access_tokens", "oauth_refresh_tokens"]) expect(await all(`SELECT 1 FROM ${table} WHERE client_id = ?`, clientId)).toHaveLength(0);
  });
});

it("cleans up apps that nobody connected, and keeps the others", async () => {
  const { clientId } = await connect(owner);
  const unused = await register();
  await env.DB.prepare("UPDATE oauth_clients SET created_at = ?").bind(Date.now() - 3_601_000).run();
  await cleanUp(env.DB);
  const left = (await all("SELECT client_id FROM oauth_clients")).map((c) => c.client_id);
  expect(left).toContain(clientId);
  expect(left).not.toContain(unused);
});
