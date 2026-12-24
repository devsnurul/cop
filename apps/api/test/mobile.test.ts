import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { randomToken, sha256, toBase64url } from "../src/platform/crypto";
import { all, Client, signedIn, testEnv, totpCode, withMfa, withToken } from "./client";

const APP = "jointventure://signed-in";
const allow = (value: string) => Object.assign(testEnv, { MOBILE_REDIRECT_URIS: value });
beforeEach(() => allow(`${APP}, https://app.example/done`));
afterEach(() => allow(""));

async function start(browser: Client, redirectUri = APP, extra = {}) {
  const codeVerifier = randomToken();
  const asked = await browser.post("/auth/mobile/authorize", { redirectUri, codeChallenge: toBase64url(await sha256(codeVerifier)), state: "state-12345", ...extra });
  const url = asked.status === 200 ? new URL(String(asked.data.url)) : null;
  return { asked, url, codeVerifier, code: url?.searchParams.get("code") ?? "" };
}
/** The app: no cookies and no Origin. */
const exchange = (body: object) => new Client().call("POST", "/auth/mobile/token", body, { "user-agent": "JointVenture/1.0 Android" }, ["origin"]);

describe("mobile sign-in", () => {
  it("gives the app a normal session that is listed and can be ended", async () => {
    const { client, email } = await signedIn();
    const { url, code, codeVerifier } = await start(client);
    expect(url?.href.startsWith(`${APP}?`)).toBe(true);
    expect(url?.searchParams.get("state")).toBe("state-12345");
    const { data, headers } = await exchange({ code, codeVerifier, redirectUri: APP });
    expect(headers.getSetCookie()).toEqual([]);
    const app = withToken(String(data.token));
    expect((await app.get("/users/me")).data).toMatchObject({ email });
    const sessions = (await client.get("/users/me/sessions")).data as unknown as { id: string; current: boolean; userAgent: string }[];
    expect(sessions).toHaveLength(2);
    const phone = sessions.find((s) => !s.current);
    expect(phone?.userAgent).toBe("Mobile app: JointVenture/1.0 Android");
    expect(JSON.stringify(await all("SELECT * FROM sessions"))).not.toContain(String(data.token));
    await client.call("DELETE", `/users/me/sessions/${String(phone?.id)}`);
    expect((await app.get("/users/me")).status).toBe(401);
    expect(await all("SELECT 1 FROM audit_events WHERE action = 'auth.mobile_signed_in' AND resource_id = ?", phone?.id)).toHaveLength(1);
  });

  it("lets the app sign out by itself", async () => {
    const { client } = await signedIn();
    const { code, codeVerifier } = await start(client);
    const app = withToken(String((await exchange({ code, codeVerifier, redirectUri: APP })).data.token));
    expect((await app.post("/auth/logout")).status).toBe(200);
    expect((await app.get("/users/me")).status).toBe(401);
    expect((await client.get("/users/me")).status).toBe(200);
  });

  it("accepts a code once, for two minutes, with the right secret and address, and never twice after a mistake", async () => {
    const { client } = await signedIn();
    const first = await start(client);
    const right = { code: first.code, codeVerifier: first.codeVerifier, redirectUri: APP };
    expect((await exchange(right)).status).toBe(200);
    expect((await exchange(right)).code).toBe("INVALID_CODE");

    for (const wrong of [{ codeVerifier: randomToken() }, { redirectUri: "https://app.example/done" }]) {
      const { code, codeVerifier } = await start(client);
      expect((await exchange({ code, codeVerifier, redirectUri: APP, ...wrong })).code).toBe("INVALID_CODE");
      expect((await exchange({ code, codeVerifier, redirectUri: APP })).code).toBe("INVALID_CODE");
    }

    const late = await start(client);
    const [row] = await all("SELECT expires_at FROM sign_in_codes");
    expect(Number(row?.expires_at)).toBeLessThanOrEqual(Date.now() + 120_000);
    await env.DB.prepare("UPDATE sign_in_codes SET expires_at = 1").run();
    expect((await exchange({ code: late.code, codeVerifier: late.codeVerifier, redirectUri: APP })).code).toBe("INVALID_CODE");

    const signedOut = await start(client);
    await client.post("/auth/logout");
    expect((await exchange({ code: signedOut.code, codeVerifier: signedOut.codeVerifier, redirectUri: APP })).code).toBe("INVALID_CODE");
  });

  it("leaves no app session behind when the browser's session ends during the exchange", async () => {
    const { client, email } = await signedIn();
    const { code, codeVerifier } = await start(client);
    // A recovery that ends just before the app's session is saved.
    await env.DB.prepare("CREATE TRIGGER test_recovery AFTER INSERT ON sessions BEGIN DELETE FROM sessions WHERE user_id = NEW.user_id AND id <> NEW.id; END").run();
    try {
      const reply = await exchange({ code, codeVerifier, redirectUri: APP });
      expect([reply.code, reply.data.token]).toEqual(["INVALID_CODE", undefined]);
    } finally {
      await env.DB.prepare("DROP TRIGGER test_recovery").run();
    }
    expect(await all("SELECT s.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ?", email)).toEqual([]);
  });

  it("is off until an address is set, and then accepts only that exact address", async () => {
    const { client } = await signedIn();
    for (const address of [`${APP}/more`, "jointventure://other", "https://evil.example/done", "https://app.example/done?x=1"]) {
      expect((await start(client, address)).asked.code).toBe("REDIRECT_NOT_ALLOWED");
    }
    allow("");
    expect((await start(client)).asked.status).toBe(404);
    expect((await exchange({ code: "x", codeVerifier: randomToken(), redirectUri: APP })).status).toBe(404);
  });

  it("gives a code after a recent check only, when the app needs one", async () => {
    const { client } = await signedIn();
    expect((await start(client, APP, { recent: true })).code).not.toBe("");
    await env.DB.prepare("UPDATE sessions SET verified_at = 1").run();
    expect((await start(client, APP, { recent: true })).asked.code).toBe("STEP_UP_REQUIRED");
    expect((await start(client)).code).not.toBe("");
  });

  it("follows the website's rules for 2FA and recent checks", async () => {
    const { email, secret } = await withMfa();
    const browser = new Client();
    await browser.login(email);
    expect((await start(browser)).asked.code).toBe("MFA_REQUIRED");
    await browser.post("/auth/mfa/verify", { code: totpCode(secret) });
    const { code, codeVerifier } = await start(browser);
    await env.DB.prepare("UPDATE sessions SET verified_at = 1 WHERE mfa_verified_at IS NOT NULL").run();
    const app = withToken(String((await exchange({ code, codeVerifier, redirectUri: APP })).data.token));
    expect((await app.get("/users/me")).data).toMatchObject({ email, mfaEnabled: true });
    // The browser's check was long ago, so signing in to the app does not make it recent.
    expect((await app.post("/organizations", { name: "From app", slug: `app-${crypto.randomUUID().slice(0, 8)}` })).code).toBe("STEP_UP_REQUIRED");
    expect((await app.post("/auth/mfa/verify", { code: totpCode(secret, 1) })).status).toBe(200);
    expect((await app.post("/organizations", { name: "From app", slug: `app-${crypto.randomUUID().slice(0, 8)}` })).status).toBe(200);
  });
});
