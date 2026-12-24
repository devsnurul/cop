import type { Me, SessionList } from "@cop/contracts";
import { APIError } from "better-auth/api";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { keyedHash } from "../../platform/crypto";
import { emailInsert } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { clearAttempts, takeAttempt } from "../../platform/locks";
import type { Auth } from "./auth";
import type { CurrentSession } from "./session";

// Short at first: anyone who knows an email can cause this lock, so it must not shut the owner out for long.
const LOCK = { baseMs: 60 * 1000, maxMs: 60 * 60 * 1000 };

const hasCode = (error: unknown, ...codes: string[]) =>
  error instanceof APIError && codes.includes(String(error.body?.code));

/** Counts password attempts per email, whether or not the account exists. */
async function countPasswordAttempt<T>(env: Env, email: string, attempt: () => Promise<T>): Promise<T> {
  const key = `password:${await keyedHash(env.AUTH_SECRET, email.toLowerCase())}`;
  if (!(await takeAttempt(env.DB, key, LOCK)).allowed) {
    throw new AppError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Wait a few minutes and try again.");
  }
  try {
    const result = await attempt();
    await clearAttempts(env.DB, key);
    return result;
  } catch (error) {
    // The password was right, so this is not a guess.
    if (hasCode(error, "EMAIL_NOT_VERIFIED")) await clearAttempts(env.DB, key);
    throw error;
  }
}

export async function signIn(env: Env, ctx: AuditContext, auth: Auth, input: { email: string; password: string }, headers: Headers) {
  const record = async (outcome: "success" | "failed" | "locked" | "unverified") =>
    env.DB.prepare("INSERT INTO login_attempts (id, email_hash, ip, outcome, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), await keyedHash(env.AUTH_SECRET, input.email.toLowerCase()), ctx.ip, outcome, Date.now())
      .run();
  try {
    const result = await countPasswordAttempt(env, input.email, () =>
      auth.api.signInEmail({ body: input, headers, returnHeaders: true }),
    );
    await record("success");
    const mfa = await env.DB.prepare("SELECT 1 FROM totp_credentials WHERE user_id = ? AND confirmed_at IS NOT NULL")
      .bind(result.response.user.id)
      .first();
    return { headers: result.headers, mfaRequired: mfa !== null };
  } catch (error) {
    if (hasCode(error, "EMAIL_NOT_VERIFIED")) {
      await record("unverified");
      throw new AppError(403, "EMAIL_NOT_VERIFIED", "Confirm your email first. We sent you a new link.");
    }
    if (hasCode(error, "INVALID_EMAIL_OR_PASSWORD")) {
      await record("failed");
      throw new AppError(401, "INVALID_CREDENTIALS", "The email or password is not correct.");
    }
    if (hasCode(error, "ACCOUNT_DEACTIVATED")) {
      await record("failed");
      throw new AppError(403, "ACCOUNT_DEACTIVATED", "This account is deactivated. Contact support.");
    }
    if (error instanceof AppError) await record("locked");
    throw error;
  }
}

/** Turns a used, expired or invented link into one clear error. */
export async function useLink<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (hasCode(error, "INVALID_TOKEN", "TOKEN_EXPIRED", "USER_NOT_FOUND", "INVALID_USER")) {
      throw new AppError(400, "INVALID_LINK", "This link has expired or was already used.");
    }
    throw error;
  }
}

export async function confirmPassword(env: Env, auth: Auth, session: CurrentSession, password: string, headers: Headers) {
  // With 2FA on, a password alone must not unlock sensitive actions.
  if (session.mfaEnabled) throw new AppError(409, "MFA_CODE_NEEDED", "Use your 2FA code instead.");
  await withPassword(env, session, () => auth.api.verifyPassword({ body: { password }, headers }));
  await env.DB.prepare("UPDATE sessions SET verified_at = ? WHERE id = ?").bind(Date.now(), session.id).run();
}

/** Google can confirm a person only when it is one of their sign-in methods and they have no 2FA. */
export async function mustConfirmWithGoogle(db: D1Database, session: CurrentSession) {
  if (session.mfaEnabled) throw new AppError(409, "MFA_CODE_NEEDED", "Use your 2FA code instead.");
  const linked = await db.prepare("SELECT 1 FROM auth_accounts WHERE user_id = ? AND provider = 'google'").bind(session.userId).first();
  if (!linked) throw new AppError(409, "GOOGLE_NOT_LINKED", "Google sign-in is not set up for this account.");
}

async function withPassword<T>(env: Env, session: CurrentSession, action: () => Promise<T>): Promise<T> {
  try {
    return await countPasswordAttempt(env, session.email, action);
  } catch (error) {
    if (hasCode(error, "INVALID_PASSWORD", "CREDENTIAL_ACCOUNT_NOT_FOUND")) {
      throw new AppError(400, "INVALID_PASSWORD", "The current password is not correct.");
    }
    throw error;
  }
}

export async function changePassword(
  env: Env,
  ctx: AuditContext,
  auth: Auth,
  session: CurrentSession,
  body: { currentPassword: string; newPassword: string },
  headers: Headers,
) {
  await withPassword(env, session, () => auth.api.changePassword({ body, headers }));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND id <> ?").bind(session.userId, session.id),
    auditInsert(env.DB, ctx, { action: "auth.password_changed", actorId: session.userId }),
    emailInsert(env.DB, {
      to: session.email,
      subject: "Your password was changed",
      text: "Your password was changed and your other devices were signed out. Your API keys and connected apps still work, and you can stop them in your organization's settings. If this was not you, reset your password now, which stops them too.",
    }),
  ]);
}

export async function unlinkGoogle(env: Env, ctx: AuditContext, session: CurrentSession) {
  // The count is part of the delete, so the last way to sign in can never be removed.
  const removed = await env.DB.prepare(
    `DELETE FROM auth_accounts WHERE user_id = ?1 AND provider = 'google'
     AND EXISTS (SELECT 1 FROM auth_accounts WHERE user_id = ?1 AND provider <> 'google')`,
  )
    .bind(session.userId)
    .run();
  if (removed.meta.changes === 0) {
    throw new AppError(409, "LAST_SIGN_IN_METHOD", "Set a password before you remove Google sign-in.");
  }
  await env.DB.batch([
    auditInsert(env.DB, ctx, { action: "auth.sign_in_method_removed", actorId: session.userId, metadata: { method: "google" } }),
    emailInsert(env.DB, {
      to: session.email,
      subject: "Google sign-in was removed",
      text: "Google sign-in was removed from your account. If this was not you, change your password now.",
    }),
  ]);
}

export async function getMe(env: Env, session: CurrentSession): Promise<Me> {
  const [accounts, codes, change, admin] = await Promise.all([
    env.DB.prepare("SELECT provider FROM auth_accounts WHERE user_id = ? ORDER BY provider")
      .bind(session.userId)
      .all<{ provider: string }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ? AND used_at IS NULL")
      .bind(session.userId)
      .first<{ n: number }>(),
    env.DB.prepare("SELECT new_email FROM email_changes WHERE user_id = ? AND status = 'pending'")
      .bind(session.userId)
      .first<{ new_email: string }>(),
    env.DB.prepare("SELECT 1 FROM platform_admins WHERE user_id = ?").bind(session.userId).first(),
  ]);
  return {
    id: session.userId,
    name: session.name,
    email: session.email,
    mfaEnabled: session.mfaEnabled,
    platformAdmin: admin !== null,
    pendingEmail: change?.new_email ?? null,
    recoveryCodesLeft: codes?.n ?? 0,
    signInMethods: accounts.results.map((a) => (a.provider === "google" ? "google" : "password")),
  };
}

export async function listSessions(env: Env, session: CurrentSession): Promise<SessionList> {
  const { results } = await env.DB.prepare(
    "SELECT id, ip, user_agent, created_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 100",
  )
    .bind(session.userId, Date.now())
    .all<{ id: string; ip: string | null; user_agent: string | null; created_at: number }>();
  return results.map((s) => ({
    id: s.id,
    current: s.id === session.id,
    createdAt: new Date(s.created_at).toISOString(),
    ipAddress: s.ip,
    userAgent: s.user_agent,
  }));
}

export async function endSession(env: Env, ctx: AuditContext, session: CurrentSession, id: string) {
  const ended = await env.DB.prepare("DELETE FROM sessions WHERE id = ? AND user_id = ?").bind(id, session.userId).run();
  if (ended.meta.changes === 0) throw new AppError(404, "NOT_FOUND", "Not found.");
  await auditInsert(env.DB, ctx, {
    action: "auth.session_ended",
    actorId: session.userId,
    resourceType: "session",
    resourceId: id,
  }).run();
}
