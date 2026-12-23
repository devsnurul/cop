import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";

/** Counts only. Platform administrators never see an organization's records here. */
export async function overview(db: D1Database) {
  const row = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM organizations) AS organizations, (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM documents) AS documents,
              (SELECT COALESCE(SUM(size), 0) FROM document_versions) AS storageBytes, (SELECT COUNT(*) FROM outbox WHERE status <> 'done') AS messagesWaiting,
              (SELECT MIN(created_at) FROM outbox WHERE status <> 'done') AS oldest, (SELECT COUNT(*) FROM account_recoveries WHERE status IN ('requested', 'waiting')) AS pendingRecoveries`,
    )
    .first<{ organizations: number; users: number; documents: number; storageBytes: number; messagesWaiting: number; oldest: number | null; pendingRecoveries: number }>();
  if (!row) throw new Error("No overview");
  const { oldest, ...rest } = row;
  return { ...rest, oldestMessageMinutes: oldest === null ? 0 : Math.floor((Date.now() - oldest) / 60_000) };
}

export async function listOrganizations(db: D1Database) {
  const { results } = await db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.status, o.created_at, (SELECT COUNT(*) FROM memberships m WHERE m.org_id = o.id AND m.status = 'active') AS members
       FROM organizations o ORDER BY o.created_at DESC LIMIT 500`,
    )
    .all<{ id: string; name: string; slug: string; status: "active" | "suspended"; created_at: number; members: number }>();
  return results.map(({ created_at, ...o }) => ({ ...o, createdAt: new Date(created_at).toISOString() }));
}

export async function setOrganizationStatus(db: D1Database, ctx: AuditContext, actorId: string, id: string, input: { status: "active" | "suspended"; reason: string }) {
  if (!(await db.prepare("SELECT 1 FROM organizations WHERE id = ?").bind(id).first())) throw new AppError(404, "NOT_FOUND", "Not found.");
  await db.batch([
    db.prepare("UPDATE organizations SET status = ? WHERE id = ?").bind(input.status, id),
    auditInsert(db, ctx, { action: `organization.${input.status === "active" ? "activated" : "suspended"}`, actorId, orgId: id, metadata: { reason: input.reason, by: "platform" } }),
  ]);
}
