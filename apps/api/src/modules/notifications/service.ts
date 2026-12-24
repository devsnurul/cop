import { NOTIFICATION_KINDS, type NotificationKind, type Operation } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { canEmail, emailInsert } from "../../platform/email";
import { outboxInsert } from "../../platform/outbox";
import type { Access } from "../authorization/access";
import { activeServices, messagesInsert } from "../messages/deliver";
import { messageRegister } from "../messages/register";

export const DECIDED_TOPIC = "approval.decided";
export const ANNOUNCEMENT_TOPIC = "announcement.sent";
export const decidedInsert = (db: D1Database, payload: { orgId: string; requestId: string }) => outboxInsert(db, DECIDED_TOPIC, payload);

type Notice = { messageId: string; orgId: string; kind: NotificationKind; title: string; path: string };
/**
 * In the app for everyone, and by email unless they turned that off. An organization with its own email or SMS service sends through that.
 * SMS goes to people who gave a number. The same message never notifies a person twice.
 * Someone who has not read the same words from the last hour gets no second copy, so an uploaded file makes one notice and not a hundred.
 */
export async function notify(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, notice: Notice, userIds: string[]): Promise<void> {
  const { DB: db } = env;
  const services = await activeServices(db, notice.orgId);
  const { results } = await db
    .prepare(
      `SELECT u.id, u.email, o.name, EXISTS (SELECT 1 FROM user_phones p WHERE p.user_id = u.id) AS phone, EXISTS (SELECT 1 FROM notification_opt_outs x WHERE x.user_id = u.id AND x.kind = ?2) AS quiet
       FROM users u JOIN organizations o ON o.id = ?1 JOIN memberships m ON m.org_id = o.id AND m.user_id = u.id AND m.status = 'active'
       WHERE u.status = 'active' AND u.id IN (SELECT value FROM json_each(?3)) AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.id = ?4 || ':' || u.id)
         AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = u.id AND n.org_id = ?1 AND n.read_at IS NULL AND n.created_at > ?5 AND n.kind = ?2 AND n.title = ?6 AND n.path = ?7)`,
    )
    .bind(notice.orgId, notice.kind, JSON.stringify(userIds), notice.messageId, Date.now() - 3_600_000, notice.title, notice.path)
    .all<{ id: string; email: string; name: string; phone: number; quiet: number }>();
  if (results.length === 0) return;
  const now = Date.now();
  // No more than the daily limit still allows, so one large group does not fill the queue that everyone shares.
  const room = (channel: "email" | "sms") => services.find((s) => s.channel === channel && s.kinds.includes(notice.kind))?.room ?? 0;
  const message = (channel: "email" | "sms", people: typeof results) =>
    messagesInsert(db, people.slice(0, room(channel)).map((r) => ({ id: `${notice.messageId}:${r.id}:${channel}`, orgId: notice.orgId, channel, userId: r.id, title: notice.title, path: notice.path, attempt: 1, kind: notice.kind })));
  await db.batch([
    db
      .prepare("INSERT INTO notifications (id, user_id, org_id, kind, title, path, created_at) SELECT ?1 || ':' || value, value, ?2, ?3, ?4, ?5, ?6 FROM json_each(?7)")
      .bind(notice.messageId, notice.orgId, notice.kind, notice.title, notice.path, now, JSON.stringify(results.map((r) => r.id))),
    ...(room("email") > 0 ? [message("email", results.filter((r) => r.quiet === 0))] : []),
    ...(room("sms") > 0 ? [message("sms", results.filter((r) => r.phone === 1))] : []),
    ...results.filter((r) => r.quiet === 0 && canEmail(env) && !services.some((s) => s.channel === "email")).map((r) => emailInsert(db, { to: r.email, subject: `${notice.title} (${r.name})`, text: `Sign in to see it: ${env.APP_URL}${notice.path}` })),
  ]);
}

/** What the people a request was about are told once it is approved. No amounts, because emails are not private enough. */
const ABOUT: Partial<Record<Operation, { kind: NotificationKind; title: string; path: string }>> = {
  capital_call: { kind: "capital_call", title: "You have a new amount to pay", path: "/funds" },
  contribution: { kind: "money", title: "Your contribution was confirmed", path: "/funds" },
  unit_issue: { kind: "money", title: "Your units were issued", path: "/funds" },
  withdrawal: { kind: "money", title: "Your withdrawal was approved", path: "/funds" },
  capital_return: { kind: "money", title: "Capital is being returned to you", path: "/funds" },
  distribution: { kind: "money", title: "Profit was distributed to you", path: "/funds" },
  payout: { kind: "money", title: "A payment was sent to you", path: "/funds" },
  share_change: { kind: "money", title: "Your shares changed", path: "/ownership" },
  unit_change: { kind: "money", title: "Your units changed", path: "/funds" },
};

/** Queue job. Tells the creator how it ended, and the shareholders it was about when it was approved. */
export async function notifyDecided(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, { orgId, requestId }: { orgId: string; requestId: string }, messageId: string): Promise<void> {
  const row = await env.DB
    .prepare("SELECT operation, status, created_by, subject_ids_json, payload_json FROM approval_requests WHERE org_id = ? AND id = ?")
    .bind(orgId, requestId)
    .first<{ operation: Operation; status: string; created_by: string; subject_ids_json: string; payload_json: string }>();
  if (!row || (row.status !== "approved" && row.status !== "rejected")) return;
  const root = `/organizations/${orgId}`;
  await notify(env, { messageId, orgId, kind: "request_decided", title: `Your request was ${row.status}`, path: `${root}/approvals` }, [row.created_by]);
  const about = ABOUT[row.operation];
  if (!about || row.status !== "approved") return;
  const { results } = await env.DB
    .prepare(
      `SELECT DISTINCT m.user_id FROM shareholders s JOIN memberships m ON m.org_id = s.org_id AND m.id = s.membership_id WHERE s.org_id = ?1 AND s.id IN (
         SELECT shareholder_id FROM payouts WHERE org_id = ?1 AND source_id = ?2 UNION SELECT shareholder_id FROM commitments WHERE org_id = ?1 AND approval_id = ?2)`,
    )
    .bind(orgId, requestId)
    .all<{ user_id: string }>();
  const people = new Set([...(JSON.parse(row.subject_ids_json) as string[]), ...results.map((r) => r.user_id)]);
  people.delete(row.created_by);
  await notify(env, { messageId: `${messageId}:about`, orgId, ...about, path: root + about.path }, [...people]);
}

export async function notifyAnnouncement(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, { orgId, title, id }: { orgId: string; title: string; id?: string }, messageId: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT user_id FROM memberships WHERE org_id = ? AND status = 'active'").bind(orgId).all<{ user_id: string }>();
  // D1 limits how much one batch holds.
  for (let i = 0; i < results.length; i += 100) await notify(env, { messageId, orgId, kind: "announcement", title, path: `/organizations/${orgId}` }, results.slice(i, i + 100).map((r) => r.user_id));
  await messageRegister(env.DB, { messageId, orgId, title, text: "", announcementId: id });
}

export async function announce(db: D1Database, ctx: AuditContext, access: Access, input: { title: string; body: string }) {
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO announcements (org_id, id, title, body, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(access.orgId, id, input.title, input.body, access.userId, Date.now()),
    outboxInsert(db, ANNOUNCEMENT_TOPIC, { orgId: access.orgId, title: input.title, id }),
    auditInsert(db, ctx, { action: "announcement.sent", actorId: access.userId, orgId: access.orgId, resourceType: "announcement", resourceId: id }),
  ]);
  return { id };
}
export async function listAnnouncements(db: D1Database, orgId: string) {
  const { results } = await db
    .prepare("SELECT a.id, a.title, a.body, u.name AS authorName, a.created_at FROM announcements a JOIN users u ON u.id = a.created_by WHERE a.org_id = ? ORDER BY a.created_at DESC LIMIT 20")
    .bind(orgId)
    .all<{ id: string; title: string; body: string; authorName: string; created_at: number }>();
  return results.map(({ created_at, ...a }) => ({ ...a, at: new Date(created_at).toISOString() }));
}

export async function listNotifications(db: D1Database, userId: string) {
  const [items, unread, account] = await db.batch([
    db
      .prepare(
        // Someone who left an organization no longer sees its notices.
        `SELECT n.id, n.kind, o.name AS organizationName, n.title, n.path, n.read_at, n.created_at FROM notifications n JOIN organizations o ON o.id = n.org_id
         JOIN memberships m ON m.org_id = n.org_id AND m.user_id = n.user_id AND m.status = 'active' WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 50`,
      )
      .bind(userId),
    db.prepare("SELECT COUNT(*) AS n FROM notifications n JOIN memberships m ON m.org_id = n.org_id AND m.user_id = n.user_id AND m.status = 'active' WHERE n.user_id = ? AND n.read_at IS NULL").bind(userId),
    db.prepare("SELECT id, title, body, read_at, created_at FROM account_notices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20").bind(userId),
  ]);
  const about = (account?.results ?? []) as { id: string; title: string; body: string; read_at: number | null; created_at: number }[];
  type Item = { id: string; kind: NotificationKind; organizationName: string; title: string; path: string; read_at: number | null; created_at: number };
  return {
    unread: ((unread?.results[0] as { n: number } | undefined)?.n ?? 0) + about.filter((n) => n.read_at === null).length,
    account: about.map(({ read_at, created_at, ...n }) => ({ ...n, read: read_at !== null, at: new Date(created_at).toISOString() })),
    items: ((items?.results ?? []) as Item[]).map(({ read_at, created_at, ...n }) => ({ ...n, read: read_at !== null, at: new Date(created_at).toISOString() })),
  };
}
export const markAllRead = (db: D1Database, userId: string) =>
  db.batch(["notifications", "account_notices"].map((table) => db.prepare(`UPDATE ${table} SET read_at = ? WHERE user_id = ? AND read_at IS NULL`).bind(Date.now(), userId)));

export async function getPreferences(db: D1Database, userId: string): Promise<Record<NotificationKind, boolean>> {
  const { results } = await db.prepare("SELECT kind FROM notification_opt_outs WHERE user_id = ?").bind(userId).all<{ kind: string }>();
  return Object.fromEntries(NOTIFICATION_KINDS.map((k) => [k, !results.some((r) => r.kind === k)])) as Record<NotificationKind, boolean>;
}
export const setPreferences = (db: D1Database, userId: string, wanted: Record<NotificationKind, boolean>) =>
  db.batch([
    db.prepare("DELETE FROM notification_opt_outs WHERE user_id = ?").bind(userId),
    db.prepare("INSERT INTO notification_opt_outs (user_id, kind) SELECT ?, value FROM json_each(?)").bind(userId, JSON.stringify(NOTIFICATION_KINDS.filter((k) => !wanted[k]))),
  ]);
