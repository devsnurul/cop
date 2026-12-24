import { auditInsert, type AuditContext } from "../../platform/audit";
import { randomToken, sha256 } from "../../platform/crypto";
import { emailInsert, sendEmail } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { CONNECTIONS_ENDED, endAllConnections } from "../api-access/service";
import type { CurrentSession } from "./session";

const WAIT_MS = 72 * 60 * 60 * 1000;
const invalidLink = () => new AppError(400, "INVALID_LINK", "This link has expired or was already used.");

/** The email changes 72 hours later, if the new address confirms and the old one does not cancel. */
export async function requestEmailChange(env: Env, ctx: AuditContext, session: CurrentSession, input: string) {
  const newEmail = input.toLowerCase();
  if (newEmail === session.email) throw new AppError(422, "SAME_EMAIL", "This is already your email.");
  const [confirm, cancel, now] = [randomToken(), randomToken(), Date.now()];
  await env.DB.batch([
    env.DB.prepare("UPDATE email_changes SET status = 'cancelled' WHERE user_id = ? AND status = 'pending'").bind(session.userId),
    env.DB.prepare(
      `INSERT INTO email_changes (id, user_id, old_email, new_email, confirm_hash, cancel_hash, status, available_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
    ).bind(crypto.randomUUID(), session.userId, session.email, newEmail, await sha256(confirm), await sha256(cancel), now + WAIT_MS, now),
    auditInsert(env.DB, ctx, { action: "auth.email_change_requested", actorId: session.userId }),
    // This token can only cancel, so it may wait in the outbox. That makes sure the warning is sent.
    emailInsert(env.DB, {
      to: session.email,
      subject: "Your email is about to change",
      text: `Someone asked to change the email of your account. It changes in 72 hours. If this was not you, cancel it now. This also signs out every device:\n\n${env.APP_URL}/cancel-email-change#token=${cancel}\n\nThen reset your password.`,
    }),
  ]);

  // The answer to the user is the same either way, so this does not reveal who has an account.
  const taken = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(newEmail).first();
  await sendEmail(env, {
    to: newEmail,
    subject: "Confirm your new email",
    text: taken
      ? "Someone asked to use this email for another account. It already has an account, so nothing will change."
      : `Confirm this address within 72 hours:\n\n${env.APP_URL}/confirm-email-change#token=${confirm}\n\nIf you did not ask for this, ignore this email.`,
  });
}

export async function confirmEmailChange(db: D1Database, token: string) {
  const now = Date.now();
  const confirmed = await db
    .prepare(
      `UPDATE email_changes SET confirmed_at = COALESCE(confirmed_at, ?1)
       WHERE confirm_hash = ?2 AND status = 'pending' AND available_at > ?1`,
    )
    .bind(now, await sha256(token))
    .run();
  if (confirmed.meta.changes === 0) throw invalidLink();
}

export async function cancelEmailChange(db: D1Database, ctx: AuditContext, token: string) {
  const change = await db
    .prepare("SELECT id, user_id, old_email FROM email_changes WHERE cancel_hash = ? AND status = 'pending'")
    .bind(await sha256(token))
    .first<{ id: string; user_id: string; old_email: string }>();
  const cancelled =
    change !== null &&
    (await runGuarded(db, [
      guard(db, "EXISTS (SELECT 1 FROM email_changes WHERE id = ? AND status = 'pending')", change.id),
      db.prepare("UPDATE email_changes SET status = 'cancelled' WHERE id = ?").bind(change.id),
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(change.user_id),
      ...endAllConnections(db, change.user_id),
      auditInsert(db, ctx, { action: "auth.email_change_cancelled", actorId: null, resourceType: "user", resourceId: change.user_id, metadata: CONNECTIONS_ENDED }),
      emailInsert(db, {
        to: change.old_email,
        subject: "Your email change was cancelled",
        text: "Your email stays the same and every device was signed out. Your API keys and connected apps were stopped too. If you did not ask for the change, reset your password.",
      }),
    ]));
  if (!cancelled) throw invalidLink();
}

/** Runs every minute. */
export async function applyDueEmailChanges(db: D1Database) {
  const now = Date.now();
  await db
    .prepare(
      `UPDATE email_changes SET status = 'cancelled' WHERE status = 'pending' AND available_at <= ?
       AND (confirmed_at IS NULL OR EXISTS (SELECT 1 FROM users WHERE email = new_email))`,
    )
    .bind(now)
    .run();
  const { results } = await db
    .prepare("SELECT id, user_id, old_email, new_email FROM email_changes WHERE status = 'pending' AND available_at <= ? LIMIT 50")
    .bind(now)
    .all<{ id: string; user_id: string; old_email: string; new_email: string }>();
  for (const change of results) {
    await runGuarded(db, [
      guard(
        db,
        `EXISTS (SELECT 1 FROM email_changes WHERE id = ?1 AND status = 'pending' AND confirmed_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM users WHERE email = ?2)`,
        change.id,
        change.new_email,
      ),
      db.prepare("UPDATE users SET email = ?, email_verified = 1, updated_at = ? WHERE id = ?").bind(change.new_email, now, change.user_id),
      db.prepare("UPDATE email_changes SET status = 'done' WHERE id = ?").bind(change.id),
      auditInsert(db, { requestId: "schedule", ip: null }, { action: "auth.email_changed", actorId: change.user_id }),
      ...[change.old_email, change.new_email].map((to) =>
        emailInsert(db, { to, subject: "Your email was changed", text: "The email of your account was changed. Sign in with the new address from now on." }),
      ),
    ]);
  }
}
