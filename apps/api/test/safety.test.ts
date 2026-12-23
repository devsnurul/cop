import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { applyDueEmailChanges } from "../src/modules/authentication/email-change";
import { applyDueRecoveries } from "../src/modules/authentication/recovery";
import { createOrganization } from "../src/modules/organizations/service";
import { all, Client, mailsTo, newEmail, PASSWORD, register, signedIn, tokenFor, totpCode, withMfa } from "./client";

const notices = async (email: string) =>
  (await all("SELECT payload_json FROM outbox")).map((m) => JSON.parse(String(m.payload_json)) as { to: string; subject: string; text: string }).filter((m) => m.to === email);
const tokenIn = (text = "") => /#token=(\S+)/.exec(text)?.[1] ?? "";
const userId = async (email: string) => String((await all("SELECT id FROM users WHERE email = ?", email))[0]?.id);
const pass72Hours = async (table: "email_changes" | "account_recoveries") => {
  await env.DB.prepare(`UPDATE ${table} SET available_at = 1`).run();
};

describe("email change", () => {
  const request = async () => {
    const { client, email } = await signedIn();
    const next = newEmail();
    expect((await client.post("/auth/email-change/request", { email: next })).status).toBe(200);
    const warning = (await notices(email)).find((n) => n.subject === "Your email is about to change");
    return { client, email, next, cancel: tokenIn(warning?.text) };
  };

  it("changes only after confirmation and 72 hours, and reset uses the old address until then", async () => {
    const { client, email, next } = await request();
    expect((await client.get("/users/me")).data).toMatchObject({ email, pendingEmail: next });
    await new Client().post("/auth/email-change/confirm", { token: tokenFor(next) });
    await applyDueEmailChanges(env.DB);
    expect((await client.get("/users/me")).data.email).toBe(email);
    const before = mailsTo(next).length;
    await new Client().post("/auth/password/forgot", { email: next });
    expect(mailsTo(next)).toHaveLength(before);
    await new Client().post("/auth/password/forgot", { email });
    expect(mailsTo(email).at(-1)?.subject).toBe("Reset your password");

    await pass72Hours("email_changes");
    await applyDueEmailChanges(env.DB);
    expect((await client.get("/users/me")).data).toMatchObject({ email: next, pendingEmail: null });
    expect((await new Client().login(email)).status).toBe(401);
    expect((await new Client().login(next)).status).toBe(200);
  });

  it("does nothing without confirmation", async () => {
    const { client, email } = await request();
    await pass72Hours("email_changes");
    await applyDueEmailChanges(env.DB);
    expect((await client.get("/users/me")).data).toMatchObject({ email, pendingEmail: null });
  });

  it("lets the old address cancel, which signs out every device", async () => {
    const { client, email, next, cancel } = await request();
    const confirm = tokenFor(next);
    await new Client().post("/auth/email-change/confirm", { token: confirm });
    expect((await new Client().post("/auth/email-change/cancel", { token: cancel })).status).toBe(200);
    expect((await client.get("/users/me")).status).toBe(401);
    expect((await new Client().post("/auth/email-change/cancel", { token: cancel })).code).toBe("INVALID_LINK");
    expect((await new Client().post("/auth/email-change/confirm", { token: confirm })).code).toBe("INVALID_LINK");
    await pass72Hours("email_changes");
    await applyDueEmailChanges(env.DB);
    expect((await new Client().login(email)).status).toBe(200);
  });

  it("does not reveal a taken address and never takes it", async () => {
    const taken = await register();
    const { client, email } = await signedIn();
    expect((await client.post("/auth/email-change/request", { email: taken })).status).toBe(200);
    expect(mailsTo(taken).at(-1)?.text).not.toContain("token=");
    await env.DB.prepare("UPDATE email_changes SET confirmed_at = 1").run();
    await pass72Hours("email_changes");
    await applyDueEmailChanges(env.DB);
    expect((await client.get("/users/me")).data.email).toBe(email);
  });

  it("needs a recent check", async () => {
    const { client, email } = await signedIn();
    await env.DB.prepare("UPDATE sessions SET created_at = 1 WHERE user_id = ?").bind(await userId(email)).run();
    expect((await client.post("/auth/email-change/request", { email: newEmail() })).code).toBe("STEP_UP_REQUIRED");
  });
});

describe("lost phone and recovery codes", () => {
  type Admin = Awaited<ReturnType<typeof withMfa>>;
  let admins: [Admin, Admin];
  let user: Admin;
  let id: string;
  const evidence = { evidenceNote: "Checked the passport on file by video call." };
  const approve = (admin: Admin) => admin.client.post(`/platform/account-recoveries/${id}/approve`, evidence);

  beforeEach(async () => {
    admins = [await withMfa(), await withMfa()];
    user = await withMfa();
    for (const { email } of admins) {
      await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) VALUES (?, 1)").bind(await userId(email)).run();
    }
    const pending = new Client();
    await pending.login(user.email);
    await pending.post("/auth/mfa/lost");
    await pending.post("/auth/mfa/lost"); // A repeat does not open a second request.
    const list = (await admins[0].client.get("/platform/account-recoveries")).data as unknown as { id: string; userEmail: string }[];
    const mine = list.filter((r) => r.userEmail === user.email);
    expect(mine).toHaveLength(1);
    id = mine[0]?.id ?? "";
  });

  it("needs two administrators and 72 hours, then forces new 2FA", async () => {
    const owner = await withMfa();
    const { orgId } = await createOrganization(env.DB, { requestId: "t", ip: null }, { name: "O", slug: crypto.randomUUID(), ownerId: await userId(owner.email) });
    await env.DB.prepare("INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, 'm', ?, 'active', 1)").bind(orgId, await userId(user.email)).run();

    expect((await approve(admins[0])).status).toBe(200);
    expect((await approve(admins[0])).code).toBe("ALREADY_APPROVED");
    await applyDueRecoveries(env.DB);
    expect((await approve(admins[1])).status).toBe(200);
    for (const email of [user.email, owner.email]) {
      expect((await notices(email)).some((n) => n.subject === "2FA will be reset in 72 hours")).toBe(true);
    }
    await applyDueRecoveries(env.DB);
    expect((await user.client.get("/users/me")).status).toBe(200);

    await pass72Hours("account_recoveries");
    await applyDueRecoveries(env.DB);
    expect((await user.client.get("/users/me")).status).toBe(401);
    const client = new Client();
    expect((await client.login(user.email)).data).toEqual({ mfaRequired: false });
    expect((await client.get("/users/me")).code).toBe("MFA_SETUP_REQUIRED");
    expect((await client.post("/auth/password/change", { currentPassword: PASSWORD, newPassword: "a brand new password" })).code).toBe("MFA_SETUP_REQUIRED");
    const { data } = await client.post("/auth/mfa/enroll");
    expect((await client.post("/auth/mfa/confirm", { code: totpCode(String(data.secret)) })).status).toBe(200);
    expect((await client.get("/users/me")).status).toBe(200);
  });

  it("can be stopped by anyone who was warned", async () => {
    await approve(admins[0]);
    await approve(admins[1]);
    const token = tokenIn((await notices(user.email)).find((n) => n.subject.includes("72 hours"))?.text);
    expect((await new Client().post("/auth/mfa/lost/stop", { token })).status).toBe(200);
    await pass72Hours("account_recoveries");
    await applyDueRecoveries(env.DB);
    expect((await user.client.get("/users/me")).data.mfaEnabled).toBe(true);
    expect((await approve(admins[1])).status).toBe(404);
  });

  it("refuses the user's own approval, everyone else, and counts parallel approvals once", async () => {
    expect((await user.client.get("/platform/account-recoveries")).status).toBe(404);
    await env.DB.prepare("INSERT INTO platform_admins (user_id, created_at) VALUES (?, 1)").bind(await userId(user.email)).run();
    expect((await approve(user)).code).toBe("OWN_RECORD");
    await Promise.all([approve(admins[0]), approve(admins[0]), approve(admins[0])]);
    const [row] = await all("SELECT status, approved_by_2 FROM account_recoveries WHERE id = ?", id);
    expect(row).toEqual({ status: "requested", approved_by_2: null });
    // The database refuses it too.
    await expect(env.DB.prepare("UPDATE account_recoveries SET approved_by_2 = approved_by_1 WHERE id = ?").bind(id).run()).rejects.toThrow(/CHECK/);
  });
});
