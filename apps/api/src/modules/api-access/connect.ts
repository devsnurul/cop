import { verifyOAuthQueryParams } from "@better-auth/oauth-provider";
import type { connectDecisionSchema } from "@cop/contracts";
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../app";
import { auditInsert } from "../../platform/audit";
import { forgetUnusedApps } from "../../platform/cleanup";
import { emailInsert } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { addressKey, tooManyRequests } from "../../platform/limits";
import { AUTH_PATH } from "../authentication/auth";
import { MCP_PATH } from "../authentication/credentials";
import { chosenOrganization, STAY_CONNECTED } from "../authentication/oauth-server";
import { auditContext, getAuth, mustBeRecent } from "../authentication/session";
import { loadAccess } from "../authorization/access";
import { listMine } from "../organizations/service";
import { organizationName } from "./service";

/**
 * What an app may say about itself. Everything else is dropped, above all the addresses that the OAuth library would
 * fetch (keys, logout), because this server must never call an address that a stranger chose.
 */
export const registrationSchema = z.object({
  client_name: z.string().max(200).transform((name) => name.replace(/\p{C}/gu, "").trim().slice(0, 80)).optional(),
  redirect_uris: z.array(z.string().max(200)).min(1).max(5),
  grant_types: z.array(z.string().max(100)).max(5).optional(),
  response_types: z.array(z.string().max(100)).max(5).optional(),
  token_endpoint_auth_method: z.enum(["none", "client_secret_post", "client_secret_basic"]).optional(),
});

export const forward = (c: Context<AppEnv>, request: Request = c.req.raw) => getAuth(c, { oauth: true }).handler(request);

/** Always stops at our consent page, whatever the app asked for, so an app never gets a new code without a person's decision. */
export async function authorize(c: Context<AppEnv>) {
  const url = new URL(c.req.url);
  const { searchParams: params } = url;
  params.set("prompt", "consent");
  if (!params.has("resource")) params.set("resource", `${c.env.APP_URL}${MCP_PATH}`);
  const scopes = params.get("scope")?.split(" ").filter(Boolean) ?? ["read", "draft"];
  params.set("scope", [...new Set([...scopes, STAY_CONNECTED])].join(" "));
  // Only the cookie, so the library always answers with a redirect.
  const response = await forward(c, new Request(url, { headers: { cookie: c.req.header("cookie") ?? "" } }));
  const page = `${c.env.APP_URL}/connect`;
  const to = new URL(response.headers.get("location") ?? page);
  if (to.origin + to.pathname === page && to.search) return response;
  // The library reports errors to the app's own address. Anyone can register an address, so that would let a link to
  // this site send people anywhere. They see the error here instead.
  const error = to.searchParams.get("error") ?? "";
  return c.redirect(`${page}?request_error=${/^[a-z_]{1,50}$/.test(error) ? error : "invalid_request"}`);
}

const HOUR = 60 * 60 * 1000;
/** So that one address can't use up the 100 places that migration 0014 leaves for apps nobody connected yet. */
const APPS_PER_HOUR = 20;

export async function register(c: Context<AppEnv>, input: z.output<typeof registrationSchema>) {
  const db = c.env.DB;
  const ip = c.req.header("cf-connecting-ip");
  const now = Date.now();
  if (ip) {
    // Here "locked_until" is when the hour ends. Counting and checking are one statement, so parallel requests can't pass together.
    const counted = await db
      .prepare(
        `INSERT INTO attempt_locks (key, failed_count, locked_until, updated_at) VALUES (?1, 1, ?2, ?3)
         ON CONFLICT (key) DO UPDATE SET failed_count = CASE WHEN locked_until <= ?3 THEN 1 ELSE failed_count + 1 END,
           locked_until = CASE WHEN locked_until <= ?3 THEN ?2 ELSE locked_until END, updated_at = ?3
         WHERE locked_until <= ?3 OR failed_count < ?4`,
      )
      .bind(`register:${addressKey(ip)}`, now + HOUR, now, APPS_PER_HOUR)
      .run();
    if (counted.meta.changes === 0) throw tooManyRequests("an hour");
  }
  await forgetUnusedApps(db).run();
  const response = await forward(c, new Request(`${c.env.APP_URL}${AUTH_PATH}/oauth2/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) }));
  // Most likely the limit in the database.
  if (response.status >= 500) return c.json({ error: "temporarily_unavailable", error_description: "No app can be added right now. Try again in an hour." }, 503);
  return response;
}

/** The scheme too when it is not a website, because the rest can then be any name the app likes. */
const shown = ({ protocol, host }: URL) => (protocol === "https:" || protocol === "http:" ? host : host ? `${protocol}//${host}` : protocol);

const expired = () => new AppError(400, "INVALID_LINK", "This connection request has expired. Go back to the app and start again.");

async function read(c: Context<AppEnv>, query: string) {
  if (!(await verifyOAuthQueryParams(query, c.env.AUTH_SECRET))) throw expired();
  const params = new URLSearchParams(query);
  const app = await c.env.DB.prepare("SELECT client_id, name FROM oauth_clients WHERE client_id = ?").bind(params.get("client_id")).first<{ client_id: string; name: string | null }>();
  if (!app) throw expired();
  const asked = params.get("scope")?.split(" ") ?? [];
  return { app, redirectUri: new URL(params.get("redirect_uri") ?? ""), scopes: (["read", "draft"] as const).filter((s) => asked.includes(s)) };
}

export async function view(c: Context<AppEnv>, query: string) {
  const { app, redirectUri, scopes } = await read(c, query);
  const mine = await listMine(c.env.DB, c.get("session").userId);
  return {
    appName: app.name ?? "Unnamed app", redirectHost: shown(redirectUri), scopes,
    organizations: mine.filter((o) => o.status === "active").map(({ id, name }) => ({ id, name })),
  };
}

export async function decide(c: Context<AppEnv>, input: z.output<typeof connectDecisionSchema>) {
  const { app, scopes } = await read(c, input.query);
  const session = c.get("session");
  if (input.accept) {
    mustBeRecent(session);
    // Checks membership, suspension and the organization's 2FA rule.
    await loadAccess(c.env.DB, session, input.organizationId);
    if (!scopes.includes(input.scope)) throw new AppError(422, "SCOPE_NOT_ASKED", "The app did not ask for this.");
  }
  const orgId = input.accept ? input.organizationId : "";
  const headers = new Headers(c.req.raw.headers);
  headers.delete("content-length");
  // "draft" includes "read". The scope is kept whole, so the app sees what it got.
  const scope = input.accept ? [...(input.scope === "draft" && scopes.includes("read") ? ["read", "draft"] : [input.scope]), STAY_CONNECTED].join(" ") : undefined;
  const response = await chosenOrganization.run(orgId, () =>
    forward(c, new Request(`${c.env.APP_URL}${AUTH_PATH}/oauth2/consent`, { method: "POST", headers, body: JSON.stringify({ accept: input.accept, scope, oauth_query: input.query }) })),
  );
  const answer = z.object({ url: z.string() }).safeParse(await response.json().catch(() => null));
  if (!response.ok || !answer.success) throw expired();
  if (orgId) {
    const consent = await c.env.DB.prepare("SELECT id FROM oauth_consents WHERE client_id = ? AND user_id = ? AND org_id = ?").bind(app.client_id, session.userId, orgId).first<{ id: string }>();
    await c.env.DB.batch([
      auditInsert(c.env.DB, auditContext(c), {
        action: "connected_app.connected", actorId: session.userId, orgId, resourceType: "connected_app", ...(consent ? { resourceId: consent.id } : {}),
        metadata: { appName: app.name, scope: input.accept ? input.scope : null },
      }),
      emailInsert(c.env.DB, {
        to: session.email, subject: "An app was connected",
        text: `"${app.name ?? "Unnamed app"}" was connected to your account in ${await organizationName(c.env.DB, orgId)}. The app chose this name itself. If this was not you, disconnect it in the organization's settings and secure the account you sign in with.`,
      }),
    ]);
  }
  return { url: answer.data.url };
}
