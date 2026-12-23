import type { MyOrganization, OrganizationDetails } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import type { Access } from "../authorization/access";
import { builtInRoleInserts } from "../authorization/service";

/** Creates an organization with its built-in roles and its first owner. */
export async function createOrganization(
  db: D1Database,
  ctx: AuditContext,
  input: { name: string; slug: string; ownerId: string; timezone?: string },
): Promise<{ orgId: string; membershipId: string }> {
  const orgId = crypto.randomUUID();
  const membershipId = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO organizations (id, name, slug, timezone, created_at) VALUES (?, ?, ?, ?, ?)").bind(orgId, input.name, input.slug, input.timezone ?? "Asia/Dhaka", now),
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

// shortcut: a fixed limit against mass creation. Raise it when someone really needs more.
const MAX_OWNED = 10;

export async function openOrganization(db: D1Database, ctx: AuditContext, input: { name: string; slug: string; timezone: string; ownerId: string }) {
  const [owned, taken] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(DISTINCT m.org_id) AS n FROM memberships m JOIN membership_roles r ON r.org_id = m.org_id AND r.membership_id = m.id
         WHERE m.user_id = ? AND r.role_id = 'owner'`,
      )
      .bind(input.ownerId)
      .first<{ n: number }>(),
    db.prepare("SELECT 1 FROM organizations WHERE slug = ?").bind(input.slug).first(),
  ]);
  if ((owned?.n ?? 0) >= MAX_OWNED) throw new AppError(409, "TOO_MANY_ORGANIZATIONS", `You can own at most ${MAX_OWNED} organizations.`);
  if (taken) throw new AppError(409, "SLUG_TAKEN", "Another organization uses this short name.");
  return { id: (await createOrganization(db, ctx, input)).orgId };
}

export async function listMine(db: D1Database, userId: string): Promise<MyOrganization[]> {
  const { results } = await db
    .prepare(
      `SELECT o.id, o.name, o.slug, o.status FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.user_id = ? AND m.status = 'active' ORDER BY o.name`,
    )
    .bind(userId)
    .all<MyOrganization>();
  return results;
}

export async function getOrganization(db: D1Database, access: Access): Promise<OrganizationDetails> {
  const row = await db
    .prepare("SELECT id, name, slug, timezone, require_mfa FROM organizations WHERE id = ?")
    .bind(access.orgId)
    .first<{ id: string; name: string; slug: string; timezone: string; require_mfa: number }>();
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  const { require_mfa, ...rest } = row;
  return { ...rest, requireMfa: require_mfa === 1, myMembershipId: access.membershipId };
}

export async function updateOrganization(db: D1Database, ctx: AuditContext, access: Access, input: { name: string; timezone: string }) {
  const before = await getOrganization(db, access);
  await db.batch([
    db.prepare("UPDATE organizations SET name = ?, timezone = ? WHERE id = ?").bind(input.name, input.timezone, access.orgId),
    auditInsert(db, ctx, {
      action: "organization.updated", actorId: access.userId, orgId: access.orgId, resourceType: "organization", resourceId: access.orgId,
      metadata: { before: { name: before.name, timezone: before.timezone }, after: input },
    }),
  ]);
}
