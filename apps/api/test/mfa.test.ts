import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { all, Client, mailsTo, PASSWORD, signedIn, tokenFor, totpCode, withMfa } from "./client";

const login = async (email: string) => {
  const client = new Client();
  expect((await client.login(email)).data).toEqual({ mfaRequired: true });
  return client;
};

describe("2FA setup", () => {
  it("turns on only after a correct code and gives ten codes that are stored as hashes", async () => {
    const { client, email } = await signedIn();
    const { data } = await client.post("/auth/mfa/enroll");
    const secret = String(data.secret);
    expect(String(data.qrSvg)).toContain("<svg");
    expect((await client.post("/auth/mfa/confirm", { code: totpCode(secret, 20) })).code).toBe("INVALID_CODE");
    expect((await client.get("/users/me")).data.mfaEnabled).toBe(false);

    const { data: confirmed } = await client.post("/auth/mfa/confirm", { code: totpCode(secret) });
    const codes = confirmed.recoveryCodes as unknown as string[];
    expect(new Set(codes).size).toBe(10);
    expect((await client.get("/users/me")).data).toMatchObject({ mfaEnabled: true, recoveryCodesLeft: 10 });
    expect((await client.post("/auth/mfa/enroll")).code).toBe("MFA_ALREADY_ENABLED");

    const stored = JSON.stringify([await all("SELECT * FROM totp_credentials"), await all("SELECT * FROM recovery_codes")]);
    expect(stored).not.toContain(secret);
    for (const code of codes) expect(stored).not.toContain(code);
    expect((await all("SELECT payload_json FROM outbox")).some((m) => String(m.payload_json).includes(email))).toBe(true);
  });

  it("makes other sessions complete 2FA as soon as it is on", async () => {
    const { client, email } = await signedIn();
    const other = (await signedIn(email)).client;
    const { data } = await client.post("/auth/mfa/enroll");
    await client.post("/auth/mfa/confirm", { code: totpCode(String(data.secret)) });
    expect((await other.get("/users/me")).code).toBe("MFA_REQUIRED");
  });
});

describe("a session waiting for 2FA", () => {
  it("reaches only 2FA and sign-out", async () => {
    const { email, secret } = await withMfa();
    const client = await login(email);
    for (const path of ["/users/me", "/users/me/sessions"]) expect((await client.get(path)).code).toBe("MFA_REQUIRED");
    for (const path of ["/auth/mfa/enroll", "/auth/mfa/disable", "/auth/mfa/recovery-codes", "/auth/google/link", "/auth/google/unlink"]) {
      expect((await client.post(path)).code).toBe("MFA_REQUIRED");
    }
    const change = { currentPassword: PASSWORD, newPassword: "a brand new password" };
    expect((await client.post("/auth/password/change", change)).code).toBe("MFA_REQUIRED");
    expect((await client.post("/auth/password/confirm", { password: PASSWORD })).code).toBe("MFA_REQUIRED");
    expect((await client.post("/auth/mfa/verify", { code: totpCode(secret) })).status).toBe(200);
    expect((await client.get("/users/me")).status).toBe(200);
  });

  it("is still required after a password reset", async () => {
    const { email } = await withMfa();
    await new Client().post("/auth/password/forgot", { email });
    await new Client().post("/auth/password/reset", { token: tokenFor(email), password: "a brand new password" });
    const client = new Client();
    expect((await client.login(email, "a brand new password")).data).toEqual({ mfaRequired: true });
    expect((await client.get("/users/me")).code).toBe("MFA_REQUIRED");
  });
});

describe("codes work once", () => {
  it("accepts a TOTP code once in simultaneous requests, and never an older one", async () => {
    const { email, secret } = await withMfa();
    const [a, b] = await Promise.all([login(email), login(email)]);
    const code = totpCode(secret);
    const results = await Promise.all([a.post("/auth/mfa/verify", { code }), b.post("/auth/mfa/verify", { code })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    const older = await login(email);
    expect((await older.post("/auth/mfa/verify", { code: totpCode(secret, -1) })).code).toBe("INVALID_CODE");
  });

  it("accepts a recovery code once in simultaneous requests, and only its owner's", async () => {
    const { email, recoveryCodes } = await withMfa();
    const stranger = await login((await withMfa()).email);
    const code = recoveryCodes[0];
    expect((await stranger.post("/auth/mfa/recover", { code })).code).toBe("INVALID_CODE");
    const [a, b] = await Promise.all([login(email), login(email)]);
    const results = await Promise.all([a.post("/auth/mfa/recover", { code }), b.post("/auth/mfa/recover", { code })]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
  });
});

describe("2FA lock", () => {
  it("locks after five wrong codes across sessions and both code types, then emails the user", async () => {
    const { email, secret, recoveryCodes } = await withMfa();
    const sessions = await Promise.all([login(email), login(email), login(email)]);
    const wrong = await Promise.all(
      Array.from({ length: 9 }, (_, i) =>
        i % 2
          ? sessions[i % 3]!.post("/auth/mfa/recover", { code: "wrong" })
          : sessions[i % 3]!.post("/auth/mfa/verify", { code: totpCode(secret, 50 + i) }),
      ),
    );
    expect(wrong.filter((r) => r.code === "INVALID_CODE")).toHaveLength(5);
    expect(wrong.filter((r) => r.code === "MFA_LOCKED")).toHaveLength(4);

    const fresh = await login(email);
    expect((await fresh.post("/auth/mfa/verify", { code: totpCode(secret) })).code).toBe("MFA_LOCKED");
    expect((await fresh.post("/auth/mfa/recover", { code: recoveryCodes[0] })).code).toBe("MFA_LOCKED");
    const notices = await all("SELECT payload_json FROM outbox WHERE payload_json LIKE '%2FA was locked%'");
    expect(notices.filter((n) => String(n.payload_json).includes(email))).toHaveLength(1);
  });

  it("doubles the lock each time", async () => {
    const { email, secret } = await withMfa();
    const client = await login(email);
    const lockMinutes = async () => {
      await client.post("/auth/mfa/verify", { code: totpCode(secret, 50) });
      const [lock] = await all("SELECT key, locked_until - updated_at AS ms FROM attempt_locks WHERE key LIKE 'mfa:%' ORDER BY updated_at DESC LIMIT 1");
      await env.DB.prepare("UPDATE attempt_locks SET locked_until = 1 WHERE key = ? AND locked_until IS NOT NULL").bind(lock?.key).run();
      return lock?.ms === null ? null : Number(lock?.ms) / 60_000;
    };
    const minutes = [];
    for (let i = 0; i < 7; i++) minutes.push(await lockMinutes());
    expect(minutes).toEqual([null, null, null, null, 15, 30, 60]);
  });
});

describe("step-up", () => {
  const makeOld = (email: string) =>
    env.DB.prepare(
      "UPDATE sessions SET created_at = created_at - 600000, verified_at = verified_at - 600000 WHERE user_id = (SELECT id FROM users WHERE email = ?)",
    )
      .bind(email)
      .run();

  it("needs a recent 2FA code, and a password is not enough", async () => {
    const { client, email, secret } = await withMfa();
    await makeOld(email);
    expect((await client.post("/auth/mfa/disable")).code).toBe("STEP_UP_REQUIRED");
    expect((await client.post("/auth/mfa/recovery-codes")).code).toBe("STEP_UP_REQUIRED");
    expect((await client.post("/auth/password/confirm", { password: PASSWORD })).code).toBe("MFA_CODE_NEEDED");
    expect((await client.post("/auth/mfa/verify", { code: totpCode(secret) })).status).toBe(200);
    expect((await client.post("/auth/mfa/disable")).status).toBe(200);
    expect((await new Client().login(email)).data).toEqual({ mfaRequired: false });
  });

  it("accepts a password when 2FA is off", async () => {
    const { client, email } = await signedIn();
    await makeOld(email);
    expect((await client.post("/auth/mfa/enroll")).code).toBe("STEP_UP_REQUIRED");
    expect((await client.post("/auth/password/confirm", { password: "wrong one here" })).code).toBe("INVALID_PASSWORD");
    expect((await client.post("/auth/password/confirm", { password: PASSWORD })).status).toBe(200);
    expect((await client.post("/auth/mfa/enroll")).status).toBe(200);
  });

  it("replaces recovery codes, so old ones stop working", async () => {
    const { client, email, recoveryCodes } = await withMfa();
    const { data } = await client.post("/auth/mfa/recovery-codes");
    const other = await login(email);
    expect((await other.post("/auth/mfa/recover", { code: recoveryCodes[0] })).code).toBe("INVALID_CODE");
    const [code] = data.recoveryCodes as unknown as string[];
    expect((await other.post("/auth/mfa/recover", { code })).status).toBe(200);
    expect(mailsTo(email).every((m) => !m.text.includes(String(code)))).toBe(true);
  });
});
