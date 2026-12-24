import type { ApiKey, apiKeyInputSchema, ConnectedApp } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { randomToken, sha256 } from "../../platform/crypto";
import { emailInsert } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import { CONSENT_MS, KEY_PREFIX } from "../authentication/credentials";
import type { Access } from "../authorization/access";
import { decide } from "../authorization/decide";

const MAX_KEYS = 20;
const iso = (time: number) => new Date(time).toISOString();
const isoOrNull = (time: number | null) => (time === null ? null : iso(time));

/** Who may suspend a member may also see and stop that member's keys and apps. Everyone else has only their own. */
const seesAll = (access: Access) => (decide(access, "member.update").allowed ? 1 : 0);

export const organizationName = async (db: D1Database, orgId: string) =>
  (await db.prepare("SELECT name FROM organizations WHERE id = ?").bind(orgId).first<string>("name")) ?? "";

/** Ending every session is how an account is recovered. Checked in the same batch, so nothing made at that moment stays behind. */
export const SIGNED_IN = "EXISTS (SELECT 1 FROM sessions WHERE id = ? AND user_id = ?)";
export const signedOut = () => new AppError(401, "UNAUTHENTICATED", "Please sign in.");

export async function createKey(db: D1Database, ctx: AuditContext, access: Access, session: { id: string; email: string }, input: z.output<typeof apiKeyInputSchema>) {
  const id = crypto.randomUUID();
  const key = `${KEY_PREFIX}${randomToken()}`;
  const prefix = key.slice(0, KEY_PREFIX.length + 6);
  const now = Date.now();
  const saved = await runGuarded(db, [
    guard(db, SIGNED_IN, session.id, access.userId),
    guard(db, "(SELECT COUNT(*) FROM api_keys WHERE org_id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > ?) < ?", access.orgId, access.userId, now, MAX_KEYS),
    db
      .prepare("INSERT INTO api_keys (org_id, id, user_id, name, key_hash, prefix, scope, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(access.orgId, id, access.userId, input.name, await sha256(key), prefix, input.scope, Date.parse(input.expiresAt), now),
    auditInsert(db, ctx, { action: "api_key.created", actorId: access.userId, orgId: access.orgId, resourceType: "api_key", resourceId: id, metadata: { ...input, prefix } }),
    emailInsert(db, {
      to: session.email, subject: "An API key was created",
      text: `An API key that starts with ${prefix} was created for your account in ${await organizationName(db, access.orgId)}. If this was not you, stop it in the organization's settings and secure the account you sign in with.`,
    }),
  ]);
  if (!saved && !(await db.prepare(`SELECT 1 WHERE ${SIGNED_IN}`).bind(session.id, access.userId).first())) throw signedOut();
  if (!saved) throw new AppError(409, "TOO_MANY_KEYS", `You already have ${MAX_KEYS} keys here. Stop one you no longer use.`);
  return { id, key };
}

export async function listKeys(db: D1Database, access: Access): Promise<ApiKey[]> {
  const { results } = await db
    .prepare(
      `SELECT k.id, k.user_id, k.name, k.prefix, k.scope, k.expires_at, k.revoked_at, k.last_used_at, k.created_at, u.name AS owner FROM api_keys k JOIN users u ON u.id = k.user_id
       WHERE k.org_id = ?1 AND (?2 = 1 OR k.user_id = ?3) ORDER BY k.created_at DESC LIMIT 200`,
    )
    .bind(access.orgId, seesAll(access), access.userId)
    .all<{ id: string; user_id: string; name: string; prefix: string; scope: ApiKey["scope"]; expires_at: number; revoked_at: number | null; last_used_at: number | null; created_at: number; owner: string }>();
  return results.map((k) => ({
    id: k.id, name: k.name, prefix: k.prefix, scope: k.scope, mine: k.user_id === access.userId, ownerName: k.owner,
    status: k.revoked_at !== null ? "revoked" : k.expires_at <= Date.now() ? "expired" : "active",
    createdAt: iso(k.created_at), expiresAt: iso(k.expires_at), lastUsedAt: isoOrNull(k.last_used_at),
  }));
}

export async function revokeKey(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM api_keys WHERE org_id = ? AND id = ? AND revoked_at IS NULL AND (? = 1 OR user_id = ?))", access.orgId, id, seesAll(access), access.userId),
    db.prepare("UPDATE api_keys SET revoked_at = ? WHERE org_id = ? AND id = ?").bind(Date.now(), access.orgId, id),
    auditInsert(db, ctx, { action: "api_key.revoked", actorId: access.userId, orgId: access.orgId, resourceType: "api_key", resourceId: id }),
  ]);
  if (!saved) throw new AppError(404, "NOT_FOUND", "Not found.");
}

export async function listApps(db: D1Database, access: Access): Promise<ConnectedApp[]> {
  const { results } = await db
    .prepare(
      `SELECT x.id, x.user_id, c.name, EXISTS (SELECT 1 FROM json_each(x.scopes) WHERE value = 'draft') AS draft, x.created_at, x.updated_at, x.last_used_at, u.name AS owner
       FROM oauth_consents x JOIN oauth_clients c ON c.client_id = x.client_id JOIN users u ON u.id = x.user_id
       WHERE x.org_id = ?1 AND (?2 = 1 OR x.user_id = ?3) ORDER BY x.created_at DESC LIMIT 200`,
    )
    .bind(access.orgId, seesAll(access), access.userId)
    .all<{ id: string; user_id: string; name: string | null; draft: number; created_at: number; updated_at: number; last_used_at: number | null; owner: string }>();
  return results.map((a) => ({
    id: a.id, appName: a.name ?? "Unnamed app", scope: a.draft ? "draft" : "read", mine: a.user_id === access.userId, ownerName: a.owner,
    createdAt: iso(a.created_at), expiresAt: iso(a.updated_at + CONSENT_MS), lastUsedAt: isoOrNull(a.last_used_at),
  }));
}

/** ?1 is the organization, and `consents` picks the rows of oauth_consents. Tokens first, because they are found through the consent. */
export const removeConsents = (db: D1Database, consents: string, ...values: unknown[]) =>
  [
    ...["oauth_access_tokens", "oauth_refresh_tokens"].map(
      (table) => `DELETE FROM ${table} WHERE org_id = ?1 AND (client_id, user_id) IN (SELECT client_id, user_id FROM oauth_consents WHERE org_id = ?1 AND ${consents})`,
    ),
    `DELETE FROM oauth_consents WHERE org_id = ?1 AND ${consents}`,
  ].map((sql) => db.prepare(sql).bind(...values));

export async function removeApp(db: D1Database, ctx: AuditContext, access: Access, id: string) {
  const saved = await runGuarded(db, [
    guard(db, "EXISTS (SELECT 1 FROM oauth_consents WHERE org_id = ? AND id = ? AND (? = 1 OR user_id = ?))", access.orgId, id, seesAll(access), access.userId),
    ...removeConsents(db, "id = ?2", access.orgId, id),
    auditInsert(db, ctx, { action: "connected_app.revoked", actorId: access.userId, orgId: access.orgId, resourceType: "connected_app", resourceId: id }),
  ]);
  if (!saved) throw new AppError(404, "NOT_FOUND", "Not found.");
}

/** When someone may have used this person's account. The owner makes new keys and connects the apps again. The first and last statements count keys and apps. */
export const endAllConnections = (db: D1Database, userId: string) => [
  db.prepare("UPDATE api_keys SET revoked_at = ?1 WHERE user_id = ?2 AND revoked_at IS NULL AND expires_at > ?1").bind(Date.now(), userId),
  ...["oauth_access_tokens", "oauth_refresh_tokens", "oauth_consents"].map((table) => db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).bind(userId)),
];
/** Goes in the audit record of whatever ended them. */
export const CONNECTIONS_ENDED = { keysAndAppsEnded: true };

/** When a membership ends. Someone who rejoins later must not find old keys working again. */
export const endConnections = (db: D1Database, orgId: string, membershipId: string) => {
  const owner = "user_id = (SELECT user_id FROM memberships WHERE org_id = ?1 AND id = ?2)";
  return [
    db.prepare(`UPDATE api_keys SET revoked_at = ?3 WHERE org_id = ?1 AND ${owner} AND revoked_at IS NULL`).bind(orgId, membershipId, Date.now()),
    ...removeConsents(db, owner, orgId, membershipId),
  ];
};
