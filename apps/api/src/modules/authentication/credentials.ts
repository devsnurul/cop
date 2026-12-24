import type { ApiScope, Rule } from "@cop/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { AppEnv } from "../../app";
import { auditInsert } from "../../platform/audit";
import { sha256 } from "../../platform/crypto";
import { AppError } from "../../platform/errors";
import { limitAddress, tooManyRequests } from "../../platform/limits";
import type { CurrentSession } from "./session";

export const KEY_PREFIX = "jvk_";
export const APP_TOKEN_PREFIX = "jvo_";
export const MCP_PATH = "/api/v1/mcp";
export const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";
const MINUTE = 60_000;
/** A connection must be confirmed again after a year, like a key. */
export const CONSENT_MS = 365 * 24 * 60 * MINUTE;

/** An API key, or the access of a connected AI app. It acts for its owner, in one organization. */
export type Credential = { id: string; orgId: string; scope: ApiScope; session: CurrentSession; label: string };

const base = "/api/v1/organizations/:orgId";
const reads = (...paths: string[]) => paths.map((path) => `GET ${base}${path}`);
/**
 * Every route a key may use. A route that is not listed refuses keys, so a new route is closed until someone adds it here.
 * Never add one that decides, executes, pays, changes access or rules, or returns files.
 */
const READ_ROUTES = new Set([
  // Reading and deleting there only answer that they do not exist.
  `POST ${MCP_PATH}`, `GET ${MCP_PATH}`, `DELETE ${MCP_PATH}`,
  "GET /api/v1/organizations",
  ...reads(
    "", "/permissions/me", "/funds", "/funds/:id", "/investments", "/commitments", "/contributions", "/payouts", "/distributions",
    "/shareholders", "/shareholders/:id", "/approvals", "/accounting/accounts", "/accounting/periods", "/accounting/entries", "/accounting/trial-balance",
    "/ownership/classes", "/ownership/classes/:id/holdings", "/ownership/classes/:id/history",
    "/analytics/dashboard", "/reports/statements", "/reports/shareholders/:id", "/audit-logs",
  ),
]);
/** Each only makes a request. Its creator can never approve it, so a second person always decides. */
const DRAFT_ROUTES = new Set(["/contributions", "/withdrawals", "/expenses"].map((path) => `POST ${base}${path}`));

/** A second fence behind the routes: whatever the owner may do, a key only reads, and may draft if its scope says so. */
export function allowedRules(rules: Rule[], scope: ApiScope): Rule[] {
  const drafts = ["contribution.create", "withdrawal.create", "expense.create"];
  return rules.filter(
    ({ effect, permission }) =>
      effect === "deny" || (permission.endsWith(".read") && permission !== "identity_document.read") || (scope === "draft" && drafts.includes(permission)),
  );
}

type Row = {
  id: string; org_id: string; user_id: string; draft: number; expires_at: number; revoked_at: number | null; last_used_at: number | null; refused_at: number | null;
  name: string; email: string; user_status: string; member: number; org_status: string; require_mfa: number; mfa_enabled: number;
};
/** `x` is the key or the app's consent. */
const OWNER = `x.id, x.org_id, x.user_id, x.last_used_at, x.refused_at, u.name, u.email, u.status AS user_status, o.status AS org_status, o.require_mfa,
  EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = x.org_id AND m.user_id = x.user_id AND m.status = 'active') AS member,
  EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = x.user_id AND t.confirmed_at IS NOT NULL) AS mfa_enabled`;
const PEOPLE = "JOIN users u ON u.id = x.user_id JOIN organizations o ON o.id = x.org_id";
const has = (column: string, value: string) => `EXISTS (SELECT 1 FROM json_each(${column}) WHERE value = ${value})`;

const KINDS = {
  api_key: {
    table: "api_keys",
    find: (db: D1Database, hash: string) =>
      db.prepare(`SELECT ${OWNER}, x.scope = 'draft' AS draft, x.expires_at, x.revoked_at FROM api_keys x ${PEOPLE} WHERE x.key_hash = ?`).bind(hash),
  },
  // Deleting the consent stops the token. It must also be meant for the MCP address, not for something else.
  connected_app: {
    table: "oauth_consents",
    find: (db: D1Database, hash: string, resource: string) =>
      db
        .prepare(
          `SELECT ${OWNER}, ${has("t.scopes", "'draft'")} AND ${has("x.scopes", "'draft'")} AS draft, MIN(t.expires_at, x.updated_at + ${CONSENT_MS}) AS expires_at, t.revoked_at
           FROM oauth_access_tokens t JOIN oauth_consents x ON x.client_id = t.client_id AND x.user_id = t.user_id AND x.org_id = t.org_id ${PEOPLE}
           WHERE t.token_hash = ? AND ${has("t.resources", "?")}`,
        )
        .bind(hash, resource),
  },
} as const;
const invalid = () => new AppError(401, "INVALID_CREDENTIAL", "This key or token does not work. It may have expired or been stopped.");

/** The scope a key needs for a route such as "GET /api/v1/organizations". Null means no key may use it. */
export const keyScopeOf = (route: string): ApiScope | null => (READ_ROUTES.has(route) ? "read" : DRAFT_ROUTES.has(route) ? "draft" : null);

function mayUseRoute(c: Context<AppEnv>, scope: ApiScope): boolean {
  const needed = matchedRoutes(c).filter((r) => r.method !== "ALL").map((r) => keyScopeOf(`${r.method} ${r.path}`));
  return needed.length > 0 && needed.every((s) => s === "read" || (s === "draft" && scope === "draft"));
}
const notForKeys = () => new AppError(403, "KEY_NOT_ALLOWED", "An API key or connected app can't be used for this.");

/** Says why this credential may not be used for this request, or null. */
function refusal(row: Row, c: Context<AppEnv>): [reason: string, error: AppError] | null {
  if (row.revoked_at !== null) return ["revoked", invalid()];
  if (row.expires_at <= Date.now()) return ["expired", invalid()];
  if (row.user_status !== "active") return ["owner_not_active", invalid()];
  if (row.member !== 1) return ["owner_not_member", invalid()];
  if (row.org_status !== "active") return ["organization_suspended", new AppError(403, "ORGANIZATION_SUSPENDED", "This organization is suspended.")];
  if (row.require_mfa === 1 && row.mfa_enabled !== 1) return ["mfa_required", new AppError(403, "MFA_SETUP_REQUIRED", "This organization asks every member to use 2FA. The key's owner must turn it on.")];
  if (!mayUseRoute(c, row.draft === 1 ? "draft" : "read")) return ["route_not_allowed", notForKeys()];
  const asked = /^\/api\/v1\/organizations\/([^/]+)/.exec(c.req.path)?.[1];
  if (asked !== undefined && asked !== row.org_id) return ["other_organization", new AppError(404, "NOT_FOUND", "Not found.")];
  return null;
}

async function resolve(c: Context<AppEnv>, token: string, kind: keyof typeof KINDS): Promise<Credential> {
  const { DB: db, APP_URL } = c.env;
  const hash = await sha256(kind === "api_key" ? token : token.slice(APP_TOKEN_PREFIX.length));
  // Counted before the database is read, so a script that ignores refusals costs nothing.
  if (!(await c.env.KEY_LIMIT.limit({ key: hash })).success) throw tooManyRequests();
  const { table, find } = KINDS[kind];
  const row = await find(db, hash, `${APP_URL}${MCP_PATH}`).first<Row>();
  if (!row) {
    // Each guess has its own key, so the limit above never stops guessing. Counted apart from sign-in, so that one
    // forgotten script can't keep everyone at its address from signing in.
    await limitAddress(c, "credential:");
    throw invalid();
  }

  const label = `${kind}:${row.id}`;
  const now = Date.now();
  // At most once a minute each, so busy or broken scripts do not turn every request into a write.
  const mark = (column: "last_used_at" | "refused_at") =>
    db.prepare(`UPDATE ${table} SET ${column} = ?1 WHERE org_id = ?2 AND id = ?3 AND COALESCE(${column}, 0) <= ?1 - ${MINUTE}`).bind(now, row.org_id, row.id).run();
  const refused = refusal(row, c);
  if (refused) {
    const [reason, error] = refused;
    if ((await mark("refused_at")).meta.changes > 0) {
      await auditInsert(db, { requestId: c.get("requestId"), ip: c.req.header("cf-connecting-ip") ?? null }, {
        action: `${kind}.refused`, actorId: row.user_id, orgId: row.org_id, resourceType: kind, resourceId: row.id, result: "denied",
        metadata: { reason, method: c.req.method, path: c.req.path },
      }).run();
    }
    throw error;
  }
  if ((row.last_used_at ?? 0) <= now - MINUTE) c.executionCtx.waitUntil(mark("last_used_at"));
  return {
    id: row.id, orgId: row.org_id, scope: row.draft === 1 ? "draft" : "read", label,
    session: {
      id: row.id, userId: row.user_id, email: row.email, name: row.name, mfaEnabled: row.mfa_enabled === 1, mfaPending: false,
      // The recent check was made when the key was created. It counts only for drafts, which someone else must approve.
      verifiedAt: c.req.method === "POST" ? now : 0,
    },
  };
}

/** Requests that a tool makes to our own routes, with the credential that was already checked. A caller cannot reach this. */
const inside = new WeakMap<Request, Credential>();
export function actAs(request: Request, credential: Credential): Request {
  inside.set(request, credential);
  return request;
}

/**
 * Called by apps, not by browsers, so they have no Origin header. They never see a cookie, and what allows them is in
 * the request itself: a one-time code with its PKCE secret, a refresh token, or nothing at all (registering an app gives it no access).
 */
const WITHOUT_COOKIES = ["/api/v1/auth/mobile/token", "/api/v1/auth/oauth2/token", "/api/v1/auth/oauth2/register", "/api/v1/auth/oauth2/revoke", MCP_PATH];

/**
 * Finds out who is calling when it is not a browser. The cookies of such a request are removed before anything reads
 * them, and only then may it skip the origin check. An invalid credential is refused, and never falls back to a cookie.
 */
export const readCredential: MiddlewareHandler<AppEnv> = async (c, next) => {
  const known = inside.get(c.req.raw);
  const token = /^bearer +(\S+) *$/i.exec(c.req.header("authorization") ?? "")?.[1];
  if (!known && token === undefined && !WITHOUT_COOKIES.includes(c.req.path)) return next();

  const headers = new Headers(c.req.raw.headers);
  headers.delete("cookie");
  c.req.raw = new Request(c.req.raw, { headers });
  c.set("cookieless", true);

  if (known) {
    if (!mayUseRoute(c, known.scope)) throw notForKeys();
    c.set("credential", known);
  } else if (token?.startsWith(KEY_PREFIX)) c.set("credential", await resolve(c, token, "api_key"));
  else if (token?.startsWith(APP_TOKEN_PREFIX) && c.req.path === MCP_PATH) c.set("credential", await resolve(c, token, "connected_app"));
  else if (token?.startsWith(APP_TOKEN_PREFIX) || c.req.path === MCP_PATH) throw invalid();
  await next();
  c.header("Set-Cookie", undefined);
};

/** The error an AI app needs to find out how to connect. */
export const challenge = (env: Env) => `Bearer resource_metadata="${env.APP_URL}${RESOURCE_METADATA_PATH}${MCP_PATH}", scope="read draft"`;
