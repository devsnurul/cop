import type { Conditions, MemberAccess, Permission, Role, Rule } from "@cop/contracts";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { loadRules, roleRules, type Access } from "./access";
import { canGive } from "./decide";
import { BUILT_IN_ROLES, type SystemRoleKey } from "./roles";

type RoleRule = Pick<Rule, "permission" | "effect" | "conditions">;
type RoleInput = { name: string; parentRoleId: string | null; rules: RoleRule[] };
type Scope = Pick<Rule, "scopeType" | "scopeId">;

const notFound = () => new AppError(404, "NOT_FOUND", "Not found.");
const wholeOrganization = { scopeType: "organization", scopeId: null, expiresAt: null } as const;

function mustHold(access: Access, rules: Rule[]) {
  if (!rules.every((rule) => canGive(access, rule))) {
    throw new AppError(403, "CANNOT_GIVE", "You can only give or change permissions you have yourself.");
  }
}

/** Nobody changes their own access, or that of someone who can do more than they can. */
export async function mustManage(db: D1Database, access: Access, membershipId: string) {
  if (membershipId === access.membershipId) {
    throw new AppError(403, "OWN_RECORD", "Someone else must change your access.");
  }
  const member = await db
    .prepare("SELECT 1 FROM memberships WHERE org_id = ? AND id = ? AND status <> 'ended'")
    .bind(access.orgId, membershipId)
    .first();
  if (!member) throw notFound();
  mustHold(access, (await loadRules(db, access.orgId, membershipId)).filter((rule) => rule.effect === "allow"));
}

/** The role, if `access` may give it to someone else for this scope and time. */
export async function mustGiveRole(db: D1Database, access: Access, roleId: string, scope: Pick<Rule, "scopeType" | "scopeId" | "expiresAt"> = wholeOrganization) {
  const role = await findRole(db, access.orgId, roleId);
  mustHold(access, role.rules.map((rule) => ({ ...rule, ...scope })));
  return role;
}

async function findRole(db: D1Database, orgId: string, roleId: string) {
  const [role, permissions] = await db.batch([
    db
      .prepare(
        `SELECT r.name, r.system_key, p.system_key AS parent_key FROM roles r
         LEFT JOIN roles p ON p.org_id = r.org_id AND p.id = r.parent_role_id WHERE r.org_id = ? AND r.id = ?`,
      )
      .bind(orgId, roleId),
    db.prepare("SELECT permission, effect, conditions_json FROM role_permissions WHERE org_id = ? AND role_id = ?").bind(orgId, roleId),
  ]);
  const row = role?.results[0] as { name: string; system_key: SystemRoleKey | null; parent_key: SystemRoleKey | null } | undefined;
  if (!row) throw notFound();
  return { name: row.name, builtIn: row.system_key !== null, rules: roleRules(row, (permissions?.results ?? []) as never) };
}

export async function listRoles(db: D1Database, orgId: string): Promise<Role[]> {
  const [roles, permissions] = await db.batch([
    db.prepare("SELECT id, name, system_key, parent_role_id FROM roles WHERE org_id = ? ORDER BY system_key IS NULL, name").bind(orgId),
    db.prepare("SELECT role_id, permission, effect, conditions_json FROM role_permissions WHERE org_id = ?").bind(orgId),
  ]);
  type Row = { id: string; name: string; system_key: SystemRoleKey | null; parent_role_id: string | null };
  type PermissionRow = { role_id: string; permission: Permission; effect: Rule["effect"]; conditions_json: string };
  return (roles?.results as Row[]).map((r) => ({
    id: r.id,
    name: r.name,
    builtIn: r.system_key !== null,
    parentRoleId: r.parent_role_id,
    rules: roleRules({ system_key: r.system_key, parent_key: null }, (permissions?.results as PermissionRow[]).filter((p) => p.role_id === r.id)),
  }));
}

/** Creates a custom role, or replaces the one with this ID. */
export async function saveRole(db: D1Database, ctx: AuditContext, access: Access, input: RoleInput, existingId?: string) {
  const before = existingId ? await findRole(db, access.orgId, existingId) : null;
  if (before?.builtIn) throw new AppError(409, "BUILT_IN_ROLE", "Built-in roles cannot be changed.");
  const parent = input.parentRoleId ? await findRole(db, access.orgId, input.parentRoleId) : null;
  if (parent && !parent.builtIn) throw new AppError(422, "INVALID_PARENT", "The parent must be a built-in role.");
  mustHold(access, [...(before?.rules ?? []), ...(parent?.rules ?? []), ...input.rules].map((r) => ({ ...r, ...wholeOrganization })));

  // A new deny also reaches everyone who already has the role.
  if (existingId && input.rules.some((rule) => rule.effect === "deny")) {
    const { results } = await db
      .prepare("SELECT DISTINCT membership_id AS id FROM membership_roles WHERE org_id = ? AND role_id = ? AND membership_id <> ?")
      .bind(access.orgId, existingId, access.membershipId)
      .all<{ id: string }>();
    for (const holder of results) await mustManage(db, access, holder.id);
  }

  const taken = await db
    .prepare("SELECT 1 FROM roles WHERE org_id = ? AND name = ? AND id <> ?")
    .bind(access.orgId, input.name, existingId ?? "")
    .first();
  if (taken) throw new AppError(409, "NAME_TAKEN", "Another role has this name.");

  const id = existingId ?? crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO roles (org_id, id, name, parent_role_id) VALUES (?, ?, ?, ?)
         ON CONFLICT (org_id, id) DO UPDATE SET name = excluded.name, parent_role_id = excluded.parent_role_id`,
      )
      .bind(access.orgId, id, input.name, input.parentRoleId),
    db.prepare("DELETE FROM role_permissions WHERE org_id = ? AND role_id = ?").bind(access.orgId, id),
    db
      .prepare(
        `INSERT INTO role_permissions (org_id, role_id, permission, effect, conditions_json)
         SELECT ?, ?, value ->> 'permission', value ->> 'effect', value ->> 'conditions' FROM json_each(?)`,
      )
      .bind(access.orgId, id, JSON.stringify(input.rules)),
    auditInsert(db, ctx, {
      action: existingId ? "role.updated" : "role.created",
      actorId: access.userId, orgId: access.orgId, resourceType: "role", resourceId: id,
      metadata: { before, after: input },
    }),
  ]);
  return { id };
}

export async function deleteRole(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const role = await findRole(db, access.orgId, id);
  if (role.builtIn) throw new AppError(409, "BUILT_IN_ROLE", "Built-in roles cannot be deleted.");
  const used = await db.prepare("SELECT 1 FROM membership_roles WHERE org_id = ? AND role_id = ?").bind(access.orgId, id).first();
  if (used) throw new AppError(409, "ROLE_IN_USE", "Remove this role from everyone first.");
  const inPolicy = await db
    .prepare(
      `SELECT 1 FROM approval_policies p WHERE org_id = ?1 AND instr(tiers_json, ?2) > 0
         AND version = (SELECT MAX(version) FROM approval_policies WHERE org_id = ?1 AND operation = p.operation)
       UNION ALL SELECT 1 FROM approval_requests WHERE org_id = ?1 AND status = 'pending' AND instr(steps_json, ?2) > 0 LIMIT 1`,
    )
    .bind(access.orgId, JSON.stringify(id))
    .first();
  if (inPolicy) throw new AppError(409, "ROLE_IN_USE", "An approval policy uses this role.");
  // A role assigned in the meantime is protected by the foreign key.
  await db.batch([
    db.prepare("DELETE FROM roles WHERE org_id = ? AND id = ?").bind(access.orgId, id),
    auditInsert(db, ctx, {
      action: "role.deleted", actorId: access.userId, orgId: access.orgId, resourceType: "role", resourceId: id, metadata: { before: role },
    }),
  ]);
}

export async function getMemberAccess(db: D1Database, orgId: string, membershipId: string): Promise<MemberAccess> {
  const [member, roles, grants] = await db.batch([
    db.prepare("SELECT 1 FROM memberships WHERE org_id = ? AND id = ?").bind(orgId, membershipId),
    db
      .prepare(
        `SELECT mr.id, mr.role_id AS roleId, r.name, mr.scope_type AS scopeType, mr.scope_id AS scopeId, mr.expires_at AS expiresAt
         FROM membership_roles mr JOIN roles r ON r.org_id = mr.org_id AND r.id = mr.role_id
         WHERE mr.org_id = ? AND mr.membership_id = ?`,
      )
      .bind(orgId, membershipId),
    db
      .prepare(
        `SELECT id, permission, effect, scope_type AS scopeType, scope_id AS scopeId, conditions_json AS conditionsJson,
                expires_at AS expiresAt, granted_by AS grantedBy, reason
         FROM permission_grants WHERE org_id = ? AND membership_id = ? ORDER BY created_at DESC`,
      )
      .bind(orgId, membershipId),
  ]);
  if (!member?.results.length) throw notFound();
  type GrantRow = Omit<MemberAccess["grants"][number], "conditions"> & { conditionsJson: string };
  return {
    roles: roles?.results as MemberAccess["roles"],
    grants: (grants?.results as GrantRow[]).map(({ conditionsJson, ...g }) => ({ ...g, conditions: JSON.parse(conditionsJson) as Conditions })),
  };
}

export async function assignRole(
  db: D1Database,
  ctx: AuditContext,
  access: Access,
  membershipId: string,
  input: Scope & { roleId: string; expiresAt: string | null },
) {
  await mustManage(db, access, membershipId);
  const expiresAt = input.expiresAt ? Date.parse(input.expiresAt) : null;
  const { scopeType, scopeId } = input;
  const role = await mustGiveRole(db, access, input.roleId, { scopeType, scopeId, expiresAt });
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type, scope_id, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, membershipId, input.roleId, scopeType, scopeId, expiresAt),
    auditInsert(db, ctx, {
      action: "role.assigned", actorId: access.userId, orgId: access.orgId, resourceType: "membership", resourceId: membershipId,
      metadata: { role: role.name, ...input },
    }),
  ]);
  return { id };
}

export async function removeRole(db: D1Database, ctx: AuditContext, access: Access, membershipId: string, id: string) {
  await mustManage(db, access, membershipId);
  const assignment = await db
    .prepare("SELECT role_id FROM membership_roles WHERE org_id = ? AND membership_id = ? AND id = ?")
    .bind(access.orgId, membershipId, id)
    .first<{ role_id: string }>();
  if (!assignment) throw notFound();
  // Removing a role that denies something gives access back.
  const { rules } = await findRole(db, access.orgId, assignment.role_id);
  mustHold(access, rules.map((rule) => ({ ...rule, ...wholeOrganization })).filter((rule) => rule.effect === "deny"));

  // The check is part of the delete, so two owners cannot remove each other at the same moment.
  const removed = await db
    .prepare(
      `DELETE FROM membership_roles WHERE org_id = ?1 AND membership_id = ?2 AND id = ?3 AND (role_id <> 'owner' OR EXISTS (
         SELECT 1 FROM membership_roles o JOIN memberships m ON m.org_id = o.org_id AND m.id = o.membership_id
         WHERE o.org_id = ?1 AND o.role_id = 'owner' AND o.scope_type = 'organization' AND o.expires_at IS NULL
           AND o.membership_id <> ?2 AND m.status = 'active'))`,
    )
    .bind(access.orgId, membershipId, id)
    .run();
  if (removed.meta.changes === 0) throw new AppError(409, "LAST_OWNER", "An organization needs at least one owner.");
  await auditInsert(db, ctx, {
    action: "role.removed", actorId: access.userId, orgId: access.orgId, resourceType: "membership", resourceId: membershipId,
    metadata: { roleId: assignment.role_id },
  }).run();
}

export async function addGrant(
  db: D1Database,
  ctx: AuditContext,
  access: Access,
  membershipId: string,
  input: RoleRule & Scope & { expiresAt: string | null; reason: string },
) {
  await mustManage(db, access, membershipId);
  const expiresAt = input.expiresAt ? Date.parse(input.expiresAt) : null;
  mustHold(access, [{ ...input, expiresAt }]);
  const id = crypto.randomUUID();
  await db.batch([
    db
      .prepare(
        `INSERT INTO permission_grants
           (org_id, id, membership_id, permission, effect, scope_type, scope_id, conditions_json, expires_at, granted_by, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        access.orgId, id, membershipId, input.permission, input.effect, input.scopeType, input.scopeId,
        JSON.stringify(input.conditions), expiresAt, access.userId, input.reason, Date.now(),
      ),
    auditInsert(db, ctx, {
      action: "grant.added", actorId: access.userId, orgId: access.orgId, resourceType: "membership", resourceId: membershipId, metadata: input,
    }),
  ]);
  return { id };
}

export async function removeGrant(db: D1Database, ctx: AuditContext, access: Access, membershipId: string, id: string) {
  await mustManage(db, access, membershipId);
  const grant = (await getMemberAccess(db, access.orgId, membershipId)).grants.find((g) => g.id === id);
  if (!grant) throw notFound();
  mustHold(access, [grant]); // Removing a deny gives access back.
  await db.batch([
    db.prepare("DELETE FROM permission_grants WHERE org_id = ? AND membership_id = ? AND id = ?").bind(access.orgId, membershipId, id),
    auditInsert(db, ctx, {
      action: "grant.removed", actorId: access.userId, orgId: access.orgId, resourceType: "membership", resourceId: membershipId, metadata: { grant },
    }),
  ]);
}

export const builtInRoleInserts = (db: D1Database, orgId: string) =>
  Object.entries(BUILT_IN_ROLES).map(([key, { name }]) =>
    db.prepare("INSERT INTO roles (org_id, id, name, system_key) VALUES (?, ?, ?, ?)").bind(orgId, key, name, key),
  );
