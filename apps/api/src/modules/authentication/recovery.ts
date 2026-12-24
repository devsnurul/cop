import { auditInsert, type AuditContext } from "../../platform/audit";
import { randomToken, sha256 } from "../../platform/crypto";
import { emailInsert } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { CONNECTIONS_ENDED, endAllConnections } from "../api-access/service";
import type { CurrentSession } from "./session";

const WAIT_MS = 72 * 60 * 60 * 1000;
const OPEN = "status IN ('requested', 'waiting')";

/** For someone who can sign in but has lost their phone and every recovery code. */
export async function requestRecovery(db: D1Database, ctx: AuditContext, session: CurrentSession) {
  if (!session.mfaPending) throw new AppError(409, "MFA_NOT_PENDING", "You do not need a reset.");
  const saved = await db
    .prepare("INSERT INTO account_recoveries (id, user_id, status, created_at) VALUES (?, ?, 'requested', ?) ON CONFLICT DO NOTHING")
    .bind(crypto.randomUUID(), session.userId, Date.now())
    .run();
  if (saved.meta.changes === 0) return; // One is already open.
  await db.batch([
    auditInsert(db, ctx, { action: "auth.recovery_requested", actorId: session.userId }),
    emailInsert(db, {
      to: session.email,
      subject: "2FA reset requested",
      text: "Someone who can sign in to your account asked support to reset your 2FA. Support will contact you to check your identity. If this was not you, secure the account you sign in with and sign out your other devices.",
    }),
  ]);
}

export async function listRecoveries(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT r.id, u.name, u.email, r.status, r.approved_by_1, r.approved_by_2, r.available_at, r.created_at
       FROM account_recoveries r JOIN users u ON u.id = r.user_id WHERE r.${OPEN} ORDER BY r.created_at LIMIT 100`,
    )
    .all<{ id: string; name: string; email: string; status: "requested" | "waiting"; approved_by_1: string | null; approved_by_2: string | null; available_at: number | null; created_at: number }>();
  return results.map((r) => ({
    id: r.id,
    userName: r.name,
    userEmail: r.email,
    status: r.status,
    approvals: Number(r.approved_by_1 !== null) + Number(r.approved_by_2 !== null),
    availableAt: r.available_at === null ? null : new Date(r.available_at).toISOString(),
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

/** The second approval starts a 72-hour wait and warns the user and the owners of their organizations. */
export async function approveRecovery(env: Env, ctx: AuditContext, adminId: string, id: string, note: string) {
  const db = env.DB;
  const row = await db
    .prepare(
      `SELECT r.user_id, u.email, u.name, r.approved_by_1, r.evidence_note FROM account_recoveries r
       JOIN users u ON u.id = r.user_id WHERE r.id = ? AND r.status = 'requested'`,
    )
    .bind(id)
    .first<{ user_id: string; email: string; name: string; approved_by_1: string | null; evidence_note: string | null }>();
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (row.user_id === adminId) throw new AppError(403, "OWN_RECORD", "Other administrators must approve your request.");
  if (row.approved_by_1 === adminId) throw new AppError(403, "ALREADY_APPROVED", "A second administrator must approve this.");

  const audit = auditInsert(db, ctx, { action: "auth.recovery_approved", actorId: adminId, resourceType: "user", resourceId: row.user_id });
  const conflict = () => new AppError(409, "CHANGED", "This request changed. Refresh and try again.");
  if (row.approved_by_1 === null) {
    const saved = await runGuarded(db, [
      guard(db, "EXISTS (SELECT 1 FROM account_recoveries WHERE id = ? AND status = 'requested' AND approved_by_1 IS NULL)", id),
      db.prepare("UPDATE account_recoveries SET approved_by_1 = ?, evidence_note = ? WHERE id = ?").bind(adminId, note, id),
      audit,
    ]);
    if (!saved) throw conflict();
    return;
  }

  const owners = await db
    .prepare(
      `SELECT DISTINCT u.email FROM memberships mine
       JOIN membership_roles r ON r.org_id = mine.org_id AND r.role_id = 'owner'
       JOIN memberships m ON m.org_id = r.org_id AND m.id = r.membership_id AND m.status = 'active'
       JOIN users u ON u.id = m.user_id
       WHERE mine.user_id = ?1 AND mine.status = 'active' AND u.id <> ?1`,
    )
    .bind(row.user_id)
    .all<{ email: string }>();
  // This token can only stop the reset, so it may wait in the outbox. That makes sure the warning is sent.
  const stop = randomToken();
  const link = `${env.APP_URL}/stop-recovery#token=${stop}`;
  const saved = await runGuarded(db, [
    guard(
      db,
      "EXISTS (SELECT 1 FROM account_recoveries WHERE id = ? AND status = 'requested' AND approved_by_1 IS NOT NULL AND approved_by_1 <> ?)",
      id,
      adminId,
    ),
    db
      .prepare("UPDATE account_recoveries SET approved_by_2 = ?, evidence_note = ?, status = 'waiting', stop_hash = ?, available_at = ? WHERE id = ?")
      .bind(adminId, `${row.evidence_note ?? ""}\n---\n${note}`, await sha256(stop), Date.now() + WAIT_MS, id),
    audit,
    ...[row.email, ...owners.results.map((o) => o.email)].map((to) =>
      emailInsert(db, {
        to,
        subject: "2FA will be reset in 72 hours",
        text: `Support approved a 2FA reset for ${row.name}. It happens in 72 hours. If this looks wrong, stop it now:\n\n${link}`,
      }),
    ),
  ]);
  if (!saved) throw conflict();
}

async function stop(db: D1Database, ctx: AuditContext, actorId: string | null, where: string, value: string): Promise<boolean> {
  const row = await db
    .prepare(`SELECT id, user_id FROM account_recoveries WHERE ${where} = ? AND ${OPEN}`)
    .bind(value)
    .first<{ id: string; user_id: string }>();
  if (!row) return false;
  return runGuarded(db, [
    guard(db, `EXISTS (SELECT 1 FROM account_recoveries WHERE id = ? AND ${OPEN})`, row.id),
    db.prepare("UPDATE account_recoveries SET status = 'stopped' WHERE id = ?").bind(row.id),
    auditInsert(db, ctx, { action: "auth.recovery_stopped", actorId, resourceType: "user", resourceId: row.user_id }),
  ]);
}

export async function stopRecovery(db: D1Database, ctx: AuditContext, token: string) {
  if (!(await stop(db, ctx, null, "stop_hash", await sha256(token)))) {
    throw new AppError(400, "INVALID_LINK", "This link has expired or was already used.");
  }
}

export async function rejectRecovery(db: D1Database, ctx: AuditContext, adminId: string, id: string) {
  if (!(await stop(db, ctx, adminId, "id", id))) throw new AppError(404, "NOT_FOUND", "Not found.");
}

/** Runs every minute. */
export async function applyDueRecoveries(db: D1Database) {
  const now = Date.now();
  const { results } = await db
    .prepare(
      `SELECT r.id, r.user_id, u.email FROM account_recoveries r JOIN users u ON u.id = r.user_id
       WHERE r.status = 'waiting' AND r.available_at <= ? LIMIT 50`,
    )
    .bind(now)
    .all<{ id: string; user_id: string; email: string }>();
  for (const { id, user_id: userId, email } of results) {
    await runGuarded(db, [
      guard(db, "EXISTS (SELECT 1 FROM account_recoveries WHERE id = ? AND status = 'waiting')", id),
      db.prepare("UPDATE account_recoveries SET status = 'done', completed_at = ? WHERE id = ?").bind(now, id),
      db.prepare("DELETE FROM totp_credentials WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(userId),
      db.prepare("DELETE FROM attempt_locks WHERE key = ?").bind(`mfa:${userId}`),
      db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
      ...endAllConnections(db, userId),
      auditInsert(db, { requestId: "schedule", ip: null }, { action: "auth.mfa_reset", actorId: null, resourceType: "user", resourceId: userId, metadata: CONNECTIONS_ENDED }),
      emailInsert(db, {
        to: email,
        subject: "Your 2FA was reset",
        text: "Your 2FA was reset and every device was signed out. Your API keys and connected apps were stopped too. Sign in, and turn 2FA on again under My account to protect it.",
      }),
    ]);
  }
}
