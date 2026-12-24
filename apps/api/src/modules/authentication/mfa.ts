import { Secret, TOTP } from "otpauth";
import { renderSVG } from "uqr";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { decrypt, encrypt, sha256 } from "../../platform/crypto";
import { emailInsert } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { clearAttempts, takeAttempt } from "../../platform/locks";
import type { CurrentSession } from "./session";

const LOCK = { baseMs: 15 * 60 * 1000, maxMs: 24 * 60 * 60 * 1000 };
const RECOVERY_CODES = 10;

const totp = (secret: string, label = "") =>
  new TOTP({ issuer: "Combination of Power", label, secret: Secret.fromBase32(secret) });
const secretContext = (userId: string) => `totp:${userId}`;
const lockKey = (userId: string) => `mfa:${userId}`;
const hashRecoveryCode = (code: string) => sha256(code.toLowerCase().replace(/[^0-9a-f]/g, ""));
const wrongCode = () => new AppError(400, "INVALID_CODE", "That code is not correct or was already used.");

function newRecoveryCodes(): string[] {
  return Array.from({ length: RECOVERY_CODES }, () => {
    const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    return (hex.match(/.{8}/g) ?? []).join("-");
  });
}

const hashAll = async (codes: string[]) => JSON.stringify(await Promise.all(codes.map(hashRecoveryCode)));

/** Returns the time step the code belongs to, or null if the code is wrong. Allows one step of clock drift. */
function matchStep(secret: string, code: string): number | null {
  const generator = totp(secret);
  const delta = generator.validate({ token: code, window: 1 });
  return delta === null ? null : generator.counter() + delta;
}

export async function startEnrollment(env: Env, session: CurrentSession) {
  const secret = new Secret({ size: 20 }).base32;
  const saved = await env.DB.prepare(
    `INSERT INTO totp_credentials (user_id, secret_ciphertext, created_at) VALUES (?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET secret_ciphertext = excluded.secret_ciphertext, created_at = excluded.created_at
     WHERE confirmed_at IS NULL`,
  )
    .bind(session.userId, await encrypt(env.TOTP_ENCRYPTION_KEYS, secret, secretContext(session.userId)), Date.now())
    .run();
  if (saved.meta.changes === 0) throw new AppError(409, "MFA_ALREADY_ENABLED", "2FA is already on.");
  return { secret, qrSvg: renderSVG(totp(secret, session.email).toString()) };
}

async function countAttempt(env: Env, ctx: AuditContext, session: CurrentSession, check: () => Promise<boolean>) {
  const attempt = await takeAttempt(env.DB, lockKey(session.userId), LOCK);
  if (!attempt.allowed) throw new AppError(429, "MFA_LOCKED", "Too many wrong codes. Try again later.");
  if (await check()) return clearAttempts(env.DB, lockKey(session.userId));

  if (attempt.locksIfWrong) {
    await env.DB.batch([
      auditInsert(env.DB, ctx, { action: "auth.mfa_locked", actorId: session.userId, result: "denied" }),
      emailInsert(env.DB, {
        to: session.email,
        subject: "2FA was locked on your account",
        text: "Someone who is signed in to your account entered several wrong 2FA codes, so 2FA is locked for a while. If this was not you, secure the account you sign in with and sign out your other devices.",
      }),
    ]);
  }
  throw wrongCode();
}

export async function confirmEnrollment(env: Env, ctx: AuditContext, session: CurrentSession, code: string) {
  const row = await env.DB.prepare(
    "SELECT secret_ciphertext FROM totp_credentials WHERE user_id = ? AND confirmed_at IS NULL",
  )
    .bind(session.userId)
    .first<{ secret_ciphertext: string }>();
  if (!row) throw new AppError(409, "MFA_NOT_STARTED", "Start 2FA setup again.");
  const secret = await decrypt(env.TOTP_ENCRYPTION_KEYS, row.secret_ciphertext, secretContext(session.userId));

  const codes = newRecoveryCodes();
  await countAttempt(env, ctx, session, async () => {
    const step = matchStep(secret, code);
    if (step === null) return false;
    const now = Date.now();
    // The ciphertext check stops a code for a replaced secret from confirming the new one.
    const [confirmed] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE totp_credentials SET confirmed_at = ?, last_used_step = ?
         WHERE user_id = ? AND confirmed_at IS NULL AND secret_ciphertext = ?`,
      ).bind(now, step, session.userId, row.secret_ciphertext),
      env.DB.prepare(
        `INSERT INTO recovery_codes (code_hash, user_id) SELECT value, ?1 FROM json_each(?2)
         WHERE NOT EXISTS (SELECT 1 FROM recovery_codes WHERE user_id = ?1)`,
      ).bind(session.userId, await hashAll(codes)),
      env.DB.prepare(
        `UPDATE sessions SET mfa_verified_at = ?1, verified_at = ?1 WHERE id = ?2
         AND EXISTS (SELECT 1 FROM totp_credentials WHERE user_id = sessions.user_id AND confirmed_at = ?1)`,
      ).bind(now, session.id),
      env.DB.prepare("UPDATE users SET mfa_setup_required = 0 WHERE id = ?").bind(session.userId),
      auditInsert(env.DB, ctx, { action: "auth.mfa_enabled", actorId: session.userId }),
      emailInsert(env.DB, {
        to: session.email,
        subject: "2FA is on",
        text: "Two-factor authentication was turned on for your account. If this was not you, contact support.",
      }),
    ]);
    if (confirmed?.meta.changes !== 1) throw new AppError(409, "MFA_NOT_STARTED", "Start 2FA setup again.");
    return true;
  });
  return codes;
}

/** Accepts an authenticator code or a recovery code. Each works once, even in simultaneous requests. */
export async function verifyMfa(
  env: Env,
  ctx: AuditContext,
  session: CurrentSession,
  input: { totp: string } | { recoveryCode: string },
) {
  if (!session.mfaEnabled) throw new AppError(409, "MFA_NOT_ENABLED", "2FA is not on.");
  await countAttempt(env, ctx, session, () =>
    "totp" in input ? useTotp(env, session.userId, input.totp) : consumeRecoveryCode(env, ctx, session, input.recoveryCode),
  );
  await env.DB.prepare("UPDATE sessions SET mfa_verified_at = ?1, verified_at = ?1 WHERE id = ?2")
    .bind(Date.now(), session.id)
    .run();
}

async function useTotp(env: Env, userId: string, code: string): Promise<boolean> {
  const row = await env.DB.prepare(
    "SELECT secret_ciphertext FROM totp_credentials WHERE user_id = ? AND confirmed_at IS NOT NULL",
  )
    .bind(userId)
    .first<{ secret_ciphertext: string }>();
  if (!row) return false;
  const step = matchStep(await decrypt(env.TOTP_ENCRYPTION_KEYS, row.secret_ciphertext, secretContext(userId)), code);
  if (step === null) return false;
  const used = await env.DB.prepare("UPDATE totp_credentials SET last_used_step = ?1 WHERE user_id = ?2 AND last_used_step < ?1")
    .bind(step, userId)
    .run();
  return used.meta.changes === 1;
}

async function consumeRecoveryCode(env: Env, ctx: AuditContext, session: CurrentSession, code: string): Promise<boolean> {
  const used = await env.DB.prepare(
    "UPDATE recovery_codes SET used_at = ? WHERE code_hash = ? AND user_id = ? AND used_at IS NULL",
  )
    .bind(Date.now(), await hashRecoveryCode(code), session.userId)
    .run();
  if (used.meta.changes !== 1) return false;
  await env.DB.batch([
    auditInsert(env.DB, ctx, { action: "auth.recovery_code_used", actorId: session.userId }),
    emailInsert(env.DB, {
      to: session.email,
      subject: "A recovery code was used",
      text: "Someone used one of your 2FA recovery codes. If this was not you, secure the account you sign in with and sign out your other devices.",
    }),
  ]);
  return true;
}

export async function replaceRecoveryCodes(env: Env, ctx: AuditContext, session: CurrentSession) {
  if (!session.mfaEnabled) throw new AppError(409, "MFA_NOT_ENABLED", "2FA is not on.");
  const codes = newRecoveryCodes();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(session.userId),
    env.DB.prepare("INSERT INTO recovery_codes (code_hash, user_id) SELECT value, ? FROM json_each(?)").bind(
      session.userId,
      await hashAll(codes),
    ),
    auditInsert(env.DB, ctx, { action: "auth.recovery_codes_replaced", actorId: session.userId }),
    emailInsert(env.DB, {
      to: session.email,
      subject: "New recovery codes were created",
      text: "Your old 2FA recovery codes no longer work. If this was not you, secure the account you sign in with and sign out your other devices.",
    }),
  ]);
  return codes;
}

export async function disableMfa(env: Env, ctx: AuditContext, session: CurrentSession) {
  if (!session.mfaEnabled) throw new AppError(409, "MFA_NOT_ENABLED", "2FA is not on.");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM totp_credentials WHERE user_id = ?").bind(session.userId),
    env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(session.userId),
    auditInsert(env.DB, ctx, { action: "auth.mfa_disabled", actorId: session.userId }),
    emailInsert(env.DB, {
      to: session.email,
      subject: "2FA is off",
      text: "Two-factor authentication was turned off for your account. If this was not you, secure the account you sign in with and sign out your other devices.",
    }),
  ]);
}
