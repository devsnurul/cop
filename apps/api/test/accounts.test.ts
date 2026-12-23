import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { cleanUp } from "../src/platform/cleanup";
import { all, Client, mailsTo, newEmail, PASSWORD, register, signedIn, tokenFor } from "./client";

describe("register and verify", () => {
  it("needs a confirmed email before sign-in", async () => {
    const email = newEmail();
    const client = new Client();
    expect((await client.post("/auth/register", { name: "A", email, password: PASSWORD })).status).toBe(200);
    expect(await client.login(email)).toMatchObject({ status: 403, code: "EMAIL_NOT_VERIFIED" });
    expect((await client.post("/auth/verify-email", { token: tokenFor(email) })).status).toBe(200);
    expect(await client.login(email)).toMatchObject({ status: 200, data: { mfaRequired: false } });
    expect((await client.get("/users/me")).data).toMatchObject({ email, mfaEnabled: false, signInMethods: ["password"] });
  });

  it("answers the same way when the email is taken, and tells only its owner", async () => {
    const email = await register();
    const input = { name: "A", password: PASSWORD };
    const taken = await new Client().post("/auth/register", { ...input, email });
    const fresh = await new Client().post("/auth/register", { ...input, email: newEmail() });
    expect([taken.status, taken.data]).toEqual([fresh.status, fresh.data]);
    expect(taken.headers.getSetCookie()).toEqual([]);
    expect(mailsTo(email).at(-1)?.subject).toBe("You already have an account");
  });

  it("rejects a short password and an invented link", async () => {
    const client = new Client();
    expect((await client.post("/auth/register", { name: "A", email: newEmail(), password: "short" })).code).toBe("INVALID_INPUT");
    expect((await client.post("/auth/verify-email", { token: "invented" })).code).toBe("INVALID_LINK");
  });
});

describe("sign-in", () => {
  it("sets a protected cookie and stores no usable session token", async () => {
    const email = await register();
    const client = new Client();
    const { headers } = await client.login(email);
    const cookie = headers.getSetCookie().find((c) => c.startsWith("__Host-cop.session_token="));
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(cookie).not.toMatch(/Domain=/i);

    const token = decodeURIComponent(client.cookies.get("__Host-cop.session_token") ?? "").split(".")[0];
    const [session] = await all("SELECT s.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ?", email);
    expect(token).toBeTruthy();
    expect(JSON.stringify(session)).not.toContain(token);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const email = await register();
    const wrong = await new Client().login(email, "wrong password!");
    const unknown = await new Client().login(newEmail(), "wrong password!");
    expect(wrong).toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
    expect(unknown).toMatchObject({ status: 401, code: "INVALID_CREDENTIALS" });
  });

  it("locks after five wrong passwords, even in parallel and for unknown emails", async () => {
    for (const email of [await register(), newEmail()]) {
      const tries = await Promise.all(Array.from({ length: 8 }, () => new Client().login(email, "wrong password!")));
      expect(tries.filter((t) => t.status === 401)).toHaveLength(5);
      expect(tries.filter((t) => t.code === "TOO_MANY_ATTEMPTS")).toHaveLength(3);
      expect((await new Client().login(email)).status).toBe(429);
    }
  });

  it("refuses a deactivated user and a request from another site", async () => {
    const { client, email } = await signedIn();
    expect((await client.call("POST", "/auth/logout", undefined, { origin: "https://evil.example" })).code).toBe("ORIGIN_NOT_ALLOWED");
    await env.DB.prepare("UPDATE users SET status = 'deactivated' WHERE email = ?").bind(email).run();
    expect((await client.get("/users/me")).status).toBe(401);
  });

  it("does not expose the library's own endpoints", async () => {
    const { client } = await signedIn();
    for (const path of ["/auth/sign-in/email", "/auth/change-email", "/auth/update-user", "/auth/delete-user"]) {
      expect((await client.post(path, {})).status).toBe(404);
    }
    expect((await client.get("/auth/list-sessions")).status).toBe(404);
  });
});

describe("passwords", () => {
  it("resets once, ends every session, and stores no usable token", async () => {
    const { client, email } = await signedIn();
    await new Client().post("/auth/password/forgot", { email });
    const token = tokenFor(email);
    expect(JSON.stringify(await all("SELECT * FROM verifications"))).not.toContain(token);

    const reset = () => new Client().post("/auth/password/reset", { token, password: "a brand new password" });
    const results = await Promise.all([reset(), reset()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await client.get("/users/me")).status).toBe(401);
    expect((await new Client().login(email)).status).toBe(401);
    expect((await new Client().login(email, "a brand new password")).status).toBe(200);
  });

  it("does not reveal unknown emails on reset", async () => {
    const email = newEmail();
    expect((await new Client().post("/auth/password/forgot", { email })).status).toBe(200);
    expect(mailsTo(email)).toEqual([]);
  });

  it("changes the password, keeps this session and ends the others", async () => {
    const { client, email } = await signedIn();
    const other = (await signedIn(email)).client;
    const newPassword = "a brand new password";
    expect((await client.post("/auth/password/change", { currentPassword: "wrong one here", newPassword })).code).toBe("INVALID_PASSWORD");
    expect((await client.post("/auth/password/change", { currentPassword: PASSWORD, newPassword })).status).toBe(200);
    expect((await client.get("/users/me")).status).toBe(200);
    expect((await other.get("/users/me")).status).toBe(401);
  });
});

describe("sessions", () => {
  it("lists and ends own sessions only", async () => {
    const { client, email } = await signedIn();
    const other = (await signedIn(email)).client;
    const stranger = (await signedIn()).client;
    const list = (await client.get("/users/me/sessions")).data as unknown as { id: string; current: boolean }[];
    expect(list).toHaveLength(2);
    const target = list.find((s) => !s.current)?.id ?? "";
    expect((await stranger.call("DELETE", `/users/me/sessions/${target}`)).status).toBe(404);
    expect((await client.call("DELETE", `/users/me/sessions/${target}`)).status).toBe(200);
    expect((await other.get("/users/me")).status).toBe(401);
  });

  it("signs out", async () => {
    const { client } = await signedIn();
    const copy = new Client();
    copy.cookies = new Map(client.cookies);
    expect((await client.post("/auth/logout")).status).toBe(200);
    expect((await copy.get("/users/me")).status).toBe(401);
  });
});

describe("audit events", () => {
  it("records sign-ins and cannot be changed, deleted or replaced", async () => {
    const { email } = await signedIn();
    const [event] = await all(
      "SELECT a.* FROM audit_events a JOIN users u ON u.id = a.actor_id WHERE u.email = ? AND action = 'auth.signed_in'",
      email,
    );
    expect(event?.request_id).toBeTruthy();
    const id = String(event?.id);
    await expect(all("UPDATE audit_events SET action = 'x' WHERE id = ?", id)).rejects.toThrow(/cannot be changed/);
    await expect(all("DELETE FROM audit_events WHERE id = ?", id)).rejects.toThrow(/cannot be deleted/);
    await expect(
      all("INSERT OR REPLACE INTO audit_events (id, action, result, created_at) VALUES (?, 'x', 'ok', 1)", id),
    ).rejects.toThrow(/cannot be replaced/);
  });
});

it("daily cleanup removes old attempts and expired sessions only", async () => {
  const { client, email } = await signedIn();
  await signedIn(email);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO login_attempts (id, email_hash, outcome, created_at) VALUES ('old', 'x', 'failed', 1)"),
    env.DB.prepare("UPDATE sessions SET expires_at = 1 WHERE id = (SELECT id FROM sessions ORDER BY created_at DESC LIMIT 1)"),
  ]);
  await cleanUp(env.DB);
  expect(await all("SELECT 1 FROM login_attempts WHERE id = 'old'")).toEqual([]);
  expect(await all("SELECT 1 FROM sessions WHERE expires_at = 1")).toEqual([]);
  expect((await client.get("/users/me")).status).toBe(200);
});
