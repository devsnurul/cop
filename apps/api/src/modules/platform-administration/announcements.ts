import type { pageQuerySchema, platformAnnouncementInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { pageStart, toPage } from "../../platform/paging";
import { iso } from "./service";

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
type Row = { id: string; org_id: string | null; organization: string | null; title: string; body: string; author: string; starts_at: number; ends_at: number; created_at: number };

export async function listAnnouncements(db: D1Database, query: z.output<typeof pageQuerySchema>) {
  const { results } = await db
    .prepare(
      `SELECT a.*, o.name AS organization, u.name AS author FROM platform_announcements a JOIN users u ON u.id = a.created_by LEFT JOIN organizations o ON o.id = a.org_id
       WHERE (a.created_at, a.id) < (?, ?) ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
    )
    .bind(...pageStart(query.cursor), query.limit + 1)
    .all<Row>();
  const { items, nextCursor } = toPage(results, query.limit);
  return {
    items: items.map((a) => ({
      id: a.id, title: a.title, body: a.body, organizationId: a.org_id, organizationName: a.organization, createdByName: a.author,
      startsAt: iso(a.starts_at), endsAt: iso(a.ends_at), createdAt: iso(a.created_at),
    })),
    nextCursor,
  };
}

export async function addAnnouncement(db: D1Database, ctx: AuditContext, actorId: string, input: z.output<typeof platformAnnouncementInputSchema>) {
  const { organizationId: orgId } = input;
  if (orgId !== null && !(await db.prepare("SELECT 1 FROM organizations WHERE id = ?").bind(orgId).first())) throw notFound();
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db
      .prepare("INSERT INTO platform_announcements (id, org_id, title, body, starts_at, ends_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, orgId, input.title, input.body, input.startsAt ? Date.parse(input.startsAt) : now, Date.parse(input.endsAt), actorId, now),
    auditInsert(db, ctx, {
      action: "platform.announcement_added", actorId, resourceType: "platform_announcement", resourceId: id, metadata: { title: input.title }, ...(orgId === null ? {} : { orgId }),
    }),
  ]);
  return { id };
}

export async function endAnnouncement(db: D1Database, ctx: AuditContext, actorId: string, id: string) {
  const now = Date.now();
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM platform_announcements WHERE id = ? AND ends_at > ?)", id, now),
    db.prepare("UPDATE platform_announcements SET ends_at = ? WHERE id = ?").bind(now, id),
    auditInsert(db, ctx, { action: "platform.announcement_ended", actorId, resourceType: "platform_announcement", resourceId: id }),
  ]);
  if (!saved) throw notFound();
}

/** What this person should see now. */
export async function currentAnnouncements(db: D1Database, userId: string) {
  const { results } = await db
    .prepare(
      `SELECT id, title, body, starts_at, ends_at FROM platform_announcements WHERE ends_at > ?1 AND starts_at <= ?1
         AND (org_id IS NULL OR org_id IN (SELECT org_id FROM memberships WHERE user_id = ?2 AND status = 'active')) ORDER BY starts_at DESC LIMIT 20`,
    )
    .bind(Date.now(), userId)
    .all<Pick<Row, "id" | "title" | "body" | "starts_at" | "ends_at">>();
  return results.map(({ starts_at, ends_at, ...a }) => ({ ...a, startsAt: iso(starts_at), endsAt: iso(ends_at) }));
}
