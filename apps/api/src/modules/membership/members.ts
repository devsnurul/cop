import type { Member } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { mustManage } from "../authorization/service";
import { endConnections } from "../api-access/service";

export async function listMembers(db: D1Database, orgId: string): Promise<Member[]> {
  // shortcut: no paging up to 500 members, add it before an organization grows past that.
  const { results } = await db
    .prepare(
      `SELECT m.id, u.name, u.email, m.status, m.department, m.joined_at,
              (SELECT json_group_array(DISTINCT r.name) FROM membership_roles mr JOIN roles r ON r.org_id = mr.org_id AND r.id = mr.role_id
               WHERE mr.org_id = m.org_id AND mr.membership_id = m.id AND (mr.expires_at IS NULL OR mr.expires_at > ?)) AS roles
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY m.status, u.name LIMIT 500`,
    )
    .bind(Date.now(), orgId)
    .all<{ id: string; name: string; email: string; status: Member["status"]; department: string | null; joined_at: number; roles: string }>();
  return results.map(({ joined_at, roles, ...m }) => ({ ...m, joinedAt: new Date(joined_at).toISOString(), roles: JSON.parse(roles) as string[] }));
}

/** Suspending keeps roles for later. Ending removes them, so someone who rejoins starts with none. */
export async function setMemberStatus(db: D1Database, ctx: AuditContext, access: Access, id: string, status: Member["status"], reason: string) {
  await mustManage(db, access, id); // Also refuses an ended member, who must apply again.
  const remove = (table: string, column: string) => db.prepare(`DELETE FROM ${table} WHERE org_id = ? AND ${column} = ?`).bind(access.orgId, id);
  const saved = await runGuarded(db, [
    // Two owners cannot suspend each other at the same moment.
    guard(
      db,
      `?3 = 'active' OR EXISTS (
         SELECT 1 FROM membership_roles r JOIN memberships m ON m.org_id = r.org_id AND m.id = r.membership_id
         WHERE r.org_id = ?1 AND r.role_id = 'owner' AND r.scope_type = 'organization' AND r.expires_at IS NULL AND m.status = 'active' AND m.id <> ?2)`,
      access.orgId, id, status,
    ),
    db.prepare("UPDATE memberships SET status = ?, ended_at = ? WHERE org_id = ? AND id = ?").bind(status, status === "ended" ? Date.now() : null, access.orgId, id),
    ...(status === "ended"
      ? [
          ...endConnections(db, access.orgId, id),
          remove("membership_roles", "membership_id"),
          remove("permission_grants", "membership_id"),
          remove("approval_delegations", "from_membership_id"),
          remove("approval_delegations", "to_membership_id"),
        ]
      : []),
    auditInsert(db, ctx, { action: `member.${status}`, actorId: access.userId, orgId: access.orgId, resourceType: "membership", resourceId: id, metadata: { reason } }),
  ]);
  if (!saved) throw new AppError(409, "LAST_OWNER", "An organization needs at least one active owner.");
}
