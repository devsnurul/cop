import type { Conditions, Permission, Rule } from "@cop/contracts";
import type { MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app";
import { auditInsert } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { allowedRules, type Credential } from "../authentication/credentials";
import { auditContext, requireRecentCheck, requireSession, type CurrentSession } from "../authentication/session";
import { decide, type Actor, type Target } from "./decide";
import { BUILT_IN_ROLES, type SystemRoleKey } from "./roles";

export type Access = Actor & { orgId: string; membershipId: string };

type ScopeRow = { scope_type: Rule["scopeType"]; scope_id: string | null; expires_at: number | null };
type RoleRow = ScopeRow & { role_id: string; system_key: SystemRoleKey | null; parent_key: SystemRoleKey | null };
type PermissionRow = { permission: Permission; effect: Rule["effect"]; conditions_json: string };

const builtIn = (key: SystemRoleKey | null) =>
  key ? BUILT_IN_ROLES[key].rules.map((rule) => ({ ...rule, effect: "allow" as const })) : [];
const parse = (row: PermissionRow) => ({
  permission: row.permission,
  effect: row.effect,
  conditions: JSON.parse(row.conditions_json) as Conditions,
});

/** A role's own rules plus those of its parent, before any scope is applied. */
export const roleRules = (role: { system_key: SystemRoleKey | null; parent_key: SystemRoleKey | null }, rows: PermissionRow[]) => [
  ...builtIn(role.system_key),
  ...builtIn(role.parent_key),
  ...rows.map(parse),
];

export async function loadRules(db: D1Database, orgId: string, membershipId: string): Promise<Rule[]> {
  const now = Date.now();
  const [roles, permissions, grants] = await db.batch([
    db
      .prepare(
        `SELECT mr.role_id, mr.scope_type, mr.scope_id, mr.expires_at, r.system_key, p.system_key AS parent_key
         FROM membership_roles mr
         JOIN roles r ON r.org_id = mr.org_id AND r.id = mr.role_id
         LEFT JOIN roles p ON p.org_id = r.org_id AND p.id = r.parent_role_id
         WHERE mr.org_id = ? AND mr.membership_id = ? AND (mr.expires_at IS NULL OR mr.expires_at > ?)`,
      )
      .bind(orgId, membershipId, now),
    db
      .prepare(
        `SELECT role_id, permission, effect, conditions_json FROM role_permissions
         WHERE org_id = ?1 AND role_id IN (SELECT role_id FROM membership_roles WHERE org_id = ?1 AND membership_id = ?2)`,
      )
      .bind(orgId, membershipId),
    db
      .prepare(
        `SELECT permission, effect, conditions_json, scope_type, scope_id, expires_at FROM permission_grants
         WHERE org_id = ? AND membership_id = ? AND (expires_at IS NULL OR expires_at > ?)`,
      )
      .bind(orgId, membershipId, now),
  ]);
  const scoped = (row: ScopeRow) => ({ scopeType: row.scope_type, scopeId: row.scope_id, expiresAt: row.expires_at });
  const rolePermissions = permissions?.results as (PermissionRow & { role_id: string })[];
  return [
    ...(roles?.results as RoleRow[]).flatMap((role) =>
      roleRules(role, rolePermissions.filter((p) => p.role_id === role.role_id)).map((rule) => ({ ...rule, ...scoped(role) })),
    ),
    ...(grants?.results as (PermissionRow & ScopeRow)[]).map((row) => ({ ...parse(row), ...scoped(row) })),
  ];
}

export async function loadAccess(db: D1Database, session: CurrentSession, orgId: string, credential?: Credential): Promise<Access> {
  if (credential && credential.orgId !== orgId) throw new AppError(404, "NOT_FOUND", "Not found.");
  const row = await db
    .prepare(
      `SELECT m.id, o.status, o.timezone, o.require_mfa FROM memberships m JOIN organizations o ON o.id = m.org_id
       WHERE m.org_id = ? AND m.user_id = ? AND m.status = 'active'`,
    )
    .bind(orgId, session.userId)
    .first<{ id: string; status: string; timezone: string; require_mfa: number }>();
  // The same answer as for an organization that does not exist.
  if (!row) throw new AppError(404, "NOT_FOUND", "Not found.");
  if (row.status !== "active") throw new AppError(403, "ORGANIZATION_SUSPENDED", "This organization is suspended.");
  if (!session.mfaEnabled && row.require_mfa === 1) {
    throw new AppError(403, "MFA_SETUP_REQUIRED", "This organization asks every member to use 2FA. Turn it on to continue.");
  }
  const own = await loadRules(db, orgId, row.id);
  const rules = credential ? allowedRules(own, credential.scope) : own;
  return { orgId, membershipId: row.id, userId: session.userId, timezone: row.timezone, rules };
}

/** For every route under /organizations/{orgId}. Loads what the user may do there. */
export const requireMember: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSession(c, async () => {
    c.set("access", await loadAccess(c.env.DB, c.get("session"), c.req.param("orgId") ?? "", c.get("credential")));
    await next();
  });
};

/** The same, and also needs a check from the last five minutes. For sensitive actions. */
export const requireMemberRecentCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireRecentCheck(c, async () => {
    c.set("access", await loadAccess(c.env.DB, c.get("session"), c.req.param("orgId") ?? "", c.get("credential")));
    await next();
  });
};

const MESSAGES = {
  DENIED: "You are not allowed to do this.",
  NOT_ALLOWED: "You are not allowed to do this.",
  OWN_REQUEST: "Someone else must approve a request you created.",
  OWN_RECORD: "Someone else must approve a change to your own record.",
};

/** Throws, and records the attempt, unless the user may do this to this target. */
export async function authorize(
  c: { env: Env } & Parameters<typeof auditContext>[0],
  permission: Permission,
  target: Target,
): Promise<Access> {
  const access = c.get("access");
  const decision = decide(access, permission, target);
  if (decision.allowed) return access;
  await auditInsert(c.env.DB, auditContext(c), {
    action: permission,
    actorId: access.userId,
    orgId: access.orgId,
    result: "denied",
    metadata: { reason: decision.reason },
    ...(target.resourceId ? { resourceId: target.resourceId } : {}),
  }).run();
  throw new AppError(403, decision.reason === "DENIED" ? "NOT_ALLOWED" : decision.reason, MESSAGES[decision.reason]);
}

/** For lists. Each row is still checked on its own, so a person with a narrow permission sees a short list. */
export async function mustHold(c: Parameters<typeof authorize>[0], permission: Permission): Promise<Access> {
  const access = c.get("access");
  if (access.rules.some((rule) => rule.permission === permission && rule.effect === "allow")) return access;
  return authorize(c, permission, {});
}
