import type { platformUserQuerySchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { pageStart, toPage } from "../../platform/paging";
import { CONNECTIONS_ENDED, endAllConnections } from "../api-access/service";
import { iso, isoOrNull } from "./service";

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const lastAdministrator = () => new AppError(409, "LAST_ADMINISTRATOR", "The platform needs at least one active administrator.");
/** Part of the batch, so two administrators cannot remove each other at the same moment. ?1 is the person affected. */
const ANOTHER_ADMINISTRATOR = "EXISTS (SELECT 1 FROM platform_admins a JOIN users u ON u.id = a.user_id AND u.status = 'active' WHERE a.user_id <> ?1)";

const auditUser = (db: D1Database, ctx: AuditContext, actorId: string, userId: string, action: string, reason: string, more: object = {}) =>
  auditInsert(db, ctx, { action, actorId, resourceType: "user", resourceId: userId, metadata: { reason, ...more } });

type Status = "active" | "deactivated";
type UserRow = { id: string; name: string; email: string; status: Status; created_at: number; mfa: number; admin: number; last: number | null };
const USER = `u.id, u.name, u.email, u.status, u.created_at, EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL) AS mfa,
  EXISTS (SELECT 1 FROM platform_admins a WHERE a.user_id = u.id) AS admin, (SELECT MAX(created_at) FROM audit_events e WHERE e.actor_id = u.id) AS last`;
const toUser = (u: UserRow) => ({
  id: u.id, name: u.name, email: u.email, status: u.status, mfaEnabled: u.mfa === 1, platformAdmin: u.admin === 1, createdAt: iso(u.created_at), lastActivityAt: isoOrNull(u.last),
});

export async function listUsers(db: D1Database, query: z.output<typeof platformUserQuerySchema>) {
  // shortcut: a search reads every user, add a search index when there are tens of thousands.
  const { results } = await db
    .prepare(
      `SELECT ${USER}, (SELECT COUNT(*) FROM memberships m WHERE m.user_id = u.id AND m.status = 'active') AS organizations FROM users u
       WHERE (u.created_at, u.id) < (?1, ?2) AND (?3 IS NULL OR u.status = ?3) AND (?4 = '' OR instr(lower(u.name), lower(?4)) > 0 OR instr(lower(u.email), lower(?4)) > 0)
       ORDER BY u.created_at DESC, u.id DESC LIMIT ?5`,
    )
    .bind(...pageStart(query.cursor), query.status ?? null, query.search, query.limit + 1)
    .all<UserRow & { organizations: number }>();
  const { items, nextCursor } = toPage(results, query.limit);
  return { items: items.map((u) => ({ ...toUser(u), organizations: u.organizations })), nextCursor };
}

export async function getUser(db: D1Database, id: string) {
  const now = Date.now();
  const [user, methods, organizations, sessions] = await db.batch([
    db.prepare(`SELECT ${USER} FROM users u WHERE u.id = ?`).bind(id),
    db.prepare("SELECT DISTINCT provider FROM auth_accounts WHERE user_id = ? ORDER BY provider").bind(id),
    db
      .prepare(
        `SELECT o.id, o.name, o.slug, m.status AS membershipStatus,
                (SELECT json_group_array(DISTINCT r.name) FROM membership_roles mr JOIN roles r ON r.org_id = mr.org_id AND r.id = mr.role_id
                 WHERE mr.org_id = m.org_id AND mr.membership_id = m.id AND (mr.expires_at IS NULL OR mr.expires_at > ?)) AS roles
         FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = ? ORDER BY o.name LIMIT 100`,
      )
      .bind(now, id),
    db.prepare("SELECT id, user_agent, created_at, expires_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 100").bind(id, now),
  ]);
  const row = user?.results[0] as UserRow | undefined;
  if (!row) throw notFound();
  type Organization = { id: string; name: string; slug: string; membershipStatus: "active" | "suspended" | "ended"; roles: string };
  type Session = { id: string; user_agent: string | null; created_at: number; expires_at: number };
  return {
    ...toUser(row),
    signInMethods: (methods?.results as { provider: string }[]).map((m) => (m.provider === "google" ? ("google" as const) : ("password" as const))),
    organizations: (organizations?.results as Organization[]).map((o) => ({ ...o, roles: JSON.parse(o.roles) as string[] })),
    sessions: (sessions?.results as Session[]).map((s) => ({ id: s.id, userAgent: s.user_agent, createdAt: iso(s.created_at), expiresAt: iso(s.expires_at) })),
  };
}

async function findStatus(db: D1Database, id: string): Promise<Status> {
  const user = await db.prepare("SELECT status FROM users WHERE id = ?").bind(id).first<{ status: Status }>();
  if (!user) throw notFound();
  return user.status;
}

/** A deactivated person is signed out and cannot sign in. Their records stay. */
export async function setUserStatus(db: D1Database, ctx: AuditContext, actorId: string, id: string, { status, reason }: { status: Status; reason: string }) {
  await findStatus(db, id);
  if (status === "deactivated" && id === actorId) throw new AppError(403, "OWN_RECORD", "Another administrator must deactivate your account.");
  const saved = await runGuarded(db, [
    guard(db, `?2 = 'active' OR ${ANOTHER_ADMINISTRATOR}`, id, status),
    db.prepare("UPDATE users SET status = ?, updated_at = ? WHERE id = ?").bind(status, Date.now(), id),
    ...(status === "deactivated" ? [db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id), ...endAllConnections(db, id)] : []),
    auditUser(db, ctx, actorId, id, `platform.user_${status === "active" ? "reactivated" : "deactivated"}`, reason, status === "deactivated" ? CONNECTIONS_ENDED : {}),
  ]);
  if (!saved) throw lastAdministrator();
}

export async function endSessions(db: D1Database, ctx: AuditContext, actorId: string, id: string, reason: string) {
  await findStatus(db, id);
  const [keys, , , apps] = await db.batch([
    ...endAllConnections(db, id),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    auditUser(db, ctx, actorId, id, "platform.user_signed_out", reason, CONNECTIONS_ENDED),
  ]);
  return { keysEnded: keys?.meta.changes ?? 0, appsEnded: apps?.meta.changes ?? 0 };
}

export async function listAdministrators(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.status, a.created_at, EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL) AS mfa
       FROM platform_admins a JOIN users u ON u.id = a.user_id ORDER BY a.created_at LIMIT 100`,
    )
    .all<{ id: string; name: string; email: string; status: Status; created_at: number; mfa: number }>();
  return results.map((a) => ({ userId: a.id, name: a.name, email: a.email, status: a.status, mfaEnabled: a.mfa === 1, since: iso(a.created_at) }));
}

export async function addAdministrator(db: D1Database, ctx: AuditContext, actorId: string, { userId, reason }: { userId: string; reason: string }) {
  if ((await findStatus(db, userId)) !== "active") throw new AppError(409, "ACCOUNT_DEACTIVATED", "This account is deactivated.");
  const saved = await runGuarded(db, [
    guard(db, "NOT EXISTS (SELECT 1 FROM platform_admins WHERE user_id = ?)", userId),
    db.prepare("INSERT INTO platform_admins (user_id, created_at) VALUES (?, ?)").bind(userId, Date.now()),
    auditUser(db, ctx, actorId, userId, "platform.administrator_added", reason),
  ]);
  if (!saved) throw new AppError(409, "ALREADY_ADMINISTRATOR", "This person is already an administrator.");
}

export async function removeAdministrator(db: D1Database, ctx: AuditContext, actorId: string, userId: string, reason: string) {
  if (!(await db.prepare("SELECT 1 FROM platform_admins WHERE user_id = ?").bind(userId).first())) throw notFound();
  const saved = await runGuarded(db, [
    guard(db, ANOTHER_ADMINISTRATOR, userId),
    db.prepare("DELETE FROM platform_admins WHERE user_id = ?").bind(userId),
    auditUser(db, ctx, actorId, userId, "platform.administrator_removed", reason),
  ]);
  if (!saved) throw lastAdministrator();
}
