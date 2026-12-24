import type { Invitation, invitationInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { randomToken, sha256 } from "../../platform/crypto";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { currentTiers } from "../approvals/service";
import { loadRules, type Access } from "../authorization/access";
import { decide } from "../authorization/decide";
import { mustGiveRole } from "../authorization/service";

/** An invitation is an application approved in advance, so it needs the same permission. */
export const INVITE = "application.approve";
const invalid = () => new AppError(400, "INVALID_LINK", "This link has expired or was already used.");

/** One person makes a link, so it must not get around a policy that asks for more people or a certain role. */
async function policyAllowsLinks(db: D1Database, orgId: string) {
  const { tiers } = await currentTiers(db, orgId, "membership_application");
  return tiers.every(({ steps }) => steps.length === 1 && steps.every((s) => s.requiredCount === 1 && s.roleId === null));
}

export async function createInvitation(env: Env, ctx: AuditContext, access: Access, input: z.output<typeof invitationInputSchema>) {
  const { DB: db } = env;
  if (!(await policyAllowsLinks(db, access.orgId))) {
    throw new AppError(409, "POLICY_NEEDS_APPROVAL", "Your approval policy for new members asks for more than one approval or a certain role, so people must apply.");
  }
  if (input.roleId) await mustGiveRole(db, access, input.roleId);
  const id = crypto.randomUUID();
  const token = randomToken();
  await db.batch([
    db
      .prepare("INSERT INTO invitations (org_id, id, token_hash, role_id, max_uses, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, await sha256(token), input.roleId, input.maxUses, Date.parse(input.expiresAt), access.userId, Date.now()),
    auditInsert(db, ctx, { action: "invitation.created", actorId: access.userId, orgId: access.orgId, resourceType: "invitation", resourceId: id, metadata: input }),
  ]);
  return { id, url: `${env.APP_URL}/join#token=${token}` };
}

export async function listInvitations(db: D1Database, orgId: string): Promise<Invitation[]> {
  const { results } = await db
    .prepare(
      `SELECT i.id, i.role_id AS roleId, r.name AS roleName, i.max_uses AS maxUses, i.uses, u.name AS createdByName, i.expires_at, i.revoked_at, i.created_at
       FROM invitations i JOIN users u ON u.id = i.created_by LEFT JOIN roles r ON r.org_id = i.org_id AND r.id = i.role_id WHERE i.org_id = ? ORDER BY i.created_at DESC LIMIT 100`,
    )
    .bind(orgId)
    .all<Omit<Invitation, "status" | "expiresAt" | "createdAt"> & { expires_at: number; revoked_at: number | null; created_at: number }>();
  return results.map(({ expires_at, revoked_at, created_at, ...i }) => ({
    ...i,
    status: revoked_at !== null ? "revoked" : i.uses >= i.maxUses ? "used" : expires_at <= Date.now() ? "expired" : "active",
    expiresAt: new Date(expires_at).toISOString(), createdAt: new Date(created_at).toISOString(),
  }));
}

export async function revokeInvitation(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM invitations WHERE org_id = ? AND id = ? AND revoked_at IS NULL)", access.orgId, id),
    db.prepare("UPDATE invitations SET revoked_at = ? WHERE org_id = ? AND id = ?").bind(Date.now(), access.orgId, id),
    auditInsert(db, ctx, { action: "invitation.revoked", actorId: access.userId, orgId: access.orgId, resourceType: "invitation", resourceId: id }),
  ]);
  if (!saved) throw new AppError(404, "NOT_FOUND", "Not found.");
}

/** ?2 is now. The creator must still be a member, so a link never outlives the person who made it. */
const USABLE = `invitations i JOIN organizations o ON o.id = i.org_id AND o.status = 'active' JOIN users u ON u.id = i.created_by AND u.status = 'active'
  JOIN memberships m ON m.org_id = i.org_id AND m.user_id = i.created_by AND m.status = 'active'
  WHERE i.revoked_at IS NULL AND i.uses < i.max_uses AND i.expires_at > ?2`;

/** The link gives only what its creator could still give now. Every failure looks the same to the visitor. */
async function findUsable(db: D1Database, token: string) {
  const row = await db
    .prepare(`SELECT i.id, i.org_id, i.role_id, i.expires_at, i.created_by, o.name, o.timezone, m.id AS creator_membership FROM ${USABLE} AND i.token_hash = ?1`)
    .bind(await sha256(token), Date.now())
    .first<{ id: string; org_id: string; role_id: string | null; expires_at: number; created_by: string; name: string; timezone: string; creator_membership: string }>();
  if (!row) throw invalid();
  const creator: Access = {
    orgId: row.org_id, membershipId: row.creator_membership, userId: row.created_by, timezone: row.timezone, rules: await loadRules(db, row.org_id, row.creator_membership),
  };
  // The approval already happened when the link was made, so only the permission is checked here.
  if (!decide(creator, INVITE, { createdBy: null, subjectIds: [] }).allowed || !(await policyAllowsLinks(db, row.org_id))) throw invalid();
  if (!row.role_id) return { ...row, roleName: null };
  if (!decide(creator, "role.manage").allowed) throw invalid();
  try {
    return { ...row, roleName: (await mustGiveRole(db, creator, row.role_id)).name };
  } catch (error) {
    throw error instanceof AppError ? invalid() : error;
  }
}

export async function viewInvitation(db: D1Database, token: string) {
  const link = await findUsable(db, token);
  return { organizationName: link.name, roleName: link.roleName, expiresAt: new Date(link.expires_at).toISOString() };
}

export async function acceptInvitation(db: D1Database, ctx: AuditContext, userId: string, token: string) {
  const link = await findUsable(db, token);
  const { org_id: orgId } = link;
  const member = await db.prepare("SELECT status FROM memberships WHERE org_id = ? AND user_id = ?").bind(orgId, userId).first<{ status: string }>();
  if (member?.status === "active") throw new AppError(409, "ALREADY_MEMBER", "You already belong to this organization.");
  if (member) throw new AppError(403, "MEMBERSHIP_CLOSED", "Your membership here was suspended or ended, so a link can't bring you back. Ask the organization.");

  const membershipId = crypto.randomUUID();
  const now = Date.now();
  const saved = await runGuarded(db, [
    guard(db, `EXISTS (SELECT 1 FROM ${USABLE} AND i.id = ?1) AND NOT EXISTS (SELECT 1 FROM memberships WHERE org_id = ?3 AND user_id = ?4)`, link.id, now, orgId, userId),
    db.prepare("UPDATE invitations SET uses = uses + 1 WHERE org_id = ? AND id = ?").bind(orgId, link.id),
    db.prepare("INSERT INTO memberships (org_id, id, user_id, status, joined_at) VALUES (?, ?, ?, 'active', ?)").bind(orgId, membershipId, userId, now),
    ...(link.role_id
      ? [
          db
            .prepare("INSERT INTO membership_roles (org_id, id, membership_id, role_id, scope_type) VALUES (?, ?, ?, ?, 'organization')")
            .bind(orgId, crypto.randomUUID(), membershipId, link.role_id),
        ]
      : []),
    auditInsert(db, ctx, {
      action: "invitation.accepted", actorId: userId, orgId, resourceType: "membership", resourceId: membershipId,
      metadata: { invitationId: link.id, createdBy: link.created_by, role: link.roleName },
    }),
  ]);
  if (!saved) throw invalid();
  return { organizationId: orgId };
}
