import { auditInsert, type AuditContext } from "../../platform/audit";
import { builtInRoleInserts } from "../authorization/service";

/** Creates an organization with its built-in roles and its first owner. The API route comes in Phase 4. */
export async function createOrganization(
  db: D1Database,
  ctx: AuditContext,
  input: { name: string; slug: string; ownerId: string },
): Promise<{ orgId: string; membershipId: string }> {
  const orgId = crypto.randomUUID();
  const membershipId = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO organizations (id, name, slug, created_at) VALUES (?, ?, ?, ?)").bind(orgId, input.name, input.slug, now),
    ...builtInRoleInserts(db, orgId),
    db
      .prepare("INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, ?, ?, 'active', ?)")
      .bind(orgId, membershipId, input.ownerId, now),
    db
      .prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type) VALUES (?, ?, ?, 'owner', 'organization')")
      .bind(orgId, crypto.randomUUID(), membershipId),
    auditInsert(db, ctx, { action: "organization.created", actorId: input.ownerId, orgId, resourceType: "organization", resourceId: orgId }),
  ]);
  return { orgId, membershipId };
}
