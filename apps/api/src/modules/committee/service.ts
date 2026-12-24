import type { committeeInputSchema, committeePostSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { today } from "../../platform/dates";
import { AppError } from "../../platform/errors";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { requirePeople } from "../teams/service";

type Post = z.infer<typeof committeePostSchema>;

export async function listPosts(db: D1Database, access: Access): Promise<Post[]> {
  // shortcut: the newest 500 terms and no paging, add it before a club has more.
  const { results } = await db
    .prepare(
      `SELECT c.id, c.title, c.person_id AS personId, p.name AS personName, c.starts_on AS startsOn, c.ends_on AS endsOn,
              c.starts_on <= ?2 AND (c.ends_on IS NULL OR c.ends_on >= ?2) AS current
       FROM committee_posts c JOIN people p ON p.org_id = c.org_id AND p.id = c.person_id
       WHERE c.org_id = ?1 ORDER BY current DESC, c.starts_on DESC, c.created_at LIMIT 500`,
    )
    .bind(access.orgId, today(access.timezone))
    .all<Omit<Post, "current"> & { current: number }>();
  return results.filter((p) => decide(access, "committee.read", { resourceId: p.id, ownerId: null }).allowed).map((p) => ({ ...p, current: p.current === 1 }));
}

export async function addPost(db: D1Database, ctx: AuditContext, { orgId, userId }: Access, input: z.output<typeof committeeInputSchema>) {
  await requirePeople(db, orgId, "personId", [input.personId]);
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO committee_posts (org_id, id, title, person_id, starts_on, ends_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(orgId, id, input.title, input.personId, input.startsOn, input.endsOn, Date.now()),
    auditInsert(db, ctx, { action: "committee.post_added", actorId: userId, orgId, resourceType: "committee_post", resourceId: id, metadata: input }),
  ]);
  return { id };
}

export async function endPost(db: D1Database, ctx: AuditContext, { orgId, userId }: Access, id: string, endsOn: string) {
  const post = await db
    .prepare("SELECT starts_on, ends_on FROM committee_posts WHERE org_id = ? AND id = ?")
    .bind(orgId, id)
    .first<{ starts_on: string; ends_on: string | null }>();
  if (!post) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (endsOn < post.starts_on) {
    const message = "The end can't be before the start.";
    throw new AppError(422, "END_BEFORE_START", message, { endsOn: [message] });
  }
  await db.batch([
    db.prepare("UPDATE committee_posts SET ends_on = ? WHERE org_id = ? AND id = ?").bind(endsOn, orgId, id),
    auditInsert(db, ctx, {
      action: "committee.post_ended", actorId: userId, orgId, resourceType: "committee_post", resourceId: id, metadata: { before: post.ends_on, after: endsOn },
    }),
  ]);
}
