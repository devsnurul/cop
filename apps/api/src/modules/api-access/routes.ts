import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { limitBody } from "../../platform/limits";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { AUTH_PATH } from "../authentication/auth";
import { MCP_PATH, RESOURCE_METADATA_PATH } from "../authentication/credentials";
import { limitByIp } from "../authentication/routes";
import { auditContext, getAuth, requireSession } from "../authentication/session";
import { requireMember, requireMemberRecentCheck } from "../authorization/access";
import * as connect from "./connect";
import { createCode, exchangeCode } from "./mobile";
import * as service from "./service";

const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const keys = "/organizations/{orgId}/api-keys" as const;
const apps = "/organizations/{orgId}/connected-apps" as const;
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };
const { doneSchema } = contracts;

const connections = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: keys, summary: "My API keys, or everyone's for who may suspend members", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.apiKeySchema)) }),
    async (c) => reply(c, await service.listKeys(c.env.DB, c.get("access"))),
  )
  .openapi(
    createRoute({ method: "post", path: keys, summary: "Create an API key. The key is shown only in this answer", middleware: requireMemberRecentCheck, request: { params: org, ...jsonBody(contracts.apiKeyInputSchema) }, responses: responds(contracts.apiKeyCreatedSchema) }),
    async (c) => reply(c, await service.createKey(c.env.DB, auditContext(c), c.get("access"), c.get("session"), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "post", path: `${keys}/{id}/revoke`, summary: "Stop an API key at once", middleware: requireMember, request: { params: one }, responses: responds(doneSchema) }),
    async (c) => {
      await service.revokeKey(c.env.DB, auditContext(c), c.get("access"), c.req.valid("param").id);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "get", path: apps, summary: "Connected AI apps", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.connectedAppSchema)) }),
    async (c) => reply(c, await service.listApps(c.env.DB, c.get("access"))),
  )
  .openapi(
    createRoute({ method: "post", path: `${apps}/{id}/revoke`, summary: "Disconnect an AI app at once", middleware: requireMember, request: { params: one }, responses: responds(doneSchema) }),
    async (c) => {
      await service.removeApp(c.env.DB, auditContext(c), c.get("access"), c.req.valid("param").id);
      return reply(c, done);
    },
  );

const consent = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "post", path: "/auth/connect/view", summary: "What an AI app asks for", middleware: requireSession, request: jsonBody(contracts.connectRequestSchema), responses: responds(contracts.connectViewSchema) }),
    async (c) => reply(c, await connect.view(c, c.req.valid("json").query)),
  )
  .openapi(
    createRoute({ method: "post", path: "/auth/connect/decide", summary: "Connect an AI app to one organization, or refuse", middleware: requireSession, request: jsonBody(contracts.connectDecisionSchema), responses: responds(contracts.redirectSchema) }),
    async (c) => reply(c, await connect.decide(c, c.req.valid("json"))),
  );

const mobile = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "post", path: "/auth/mobile/authorize", summary: "Give the mobile app a one-time code. Called by the website", middleware: requireSession, request: jsonBody(contracts.mobileAuthorizeSchema), responses: responds(contracts.redirectSchema) }),
    async (c) => reply(c, await createCode(c.env, c.get("session"), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "post", path: "/auth/mobile/token", summary: "Exchange the one-time code for a session token. Called by the app", middleware: limitByIp, request: jsonBody(contracts.mobileTokenRequestSchema), responses: responds(contracts.mobileTokenSchema) }),
    async (c) => reply(c, await exchangeCode(c.env, auditContext(c), getAuth(c), c.req.header("user-agent") ?? "", c.req.valid("json"))),
  );

// OAuth 2.1 for AI apps. These follow the OAuth standards, not this API's own shapes. No other address of the library is exposed.
const oauth = new OpenAPIHono<AppEnv>();
const oauthPath = "/auth/oauth2";
// These requests are always small. Without this, one that calls itself an upload could be as large as a file.
oauth.use(`${oauthPath}/*`, limitBody(8 * 1024));
oauth.get(`${oauthPath}/authorize`, limitByIp, connect.authorize);
oauth.post(`${oauthPath}/token`, limitByIp, (c) => connect.forward(c));
oauth.post(`${oauthPath}/revoke`, limitByIp, (c) => connect.forward(c));
oauth.post(`${oauthPath}/register`, limitByIp, async (c) => {
  const isJson = /^application\/json\b/i.test(c.req.header("content-type") ?? "");
  const input = connect.registrationSchema.safeParse(isJson ? await c.req.json().catch(() => null) : null);
  if (!input.success) return c.json({ error: "invalid_client_metadata", error_description: "Send JSON with 1 to 5 redirect_uris of at most 200 characters, and use none, client_secret_post or client_secret_basic." }, 400);
  return connect.register(c, input.data);
});

export const apiAccess = new OpenAPIHono<AppEnv>().route("/", connections).route("/", consent).route("/", mobile).route("/", oauth);

/** At the root of the site, where the standards put them. */
export const discovery = new OpenAPIHono<AppEnv>();
for (const path of [RESOURCE_METADATA_PATH, `${RESOURCE_METADATA_PATH}${MCP_PATH}`]) {
  discovery.get(path, (c) =>
    c.json({
      resource: `${c.env.APP_URL}${MCP_PATH}`, resource_name: "Joint Venture", authorization_servers: [`${c.env.APP_URL}${AUTH_PATH}`],
      scopes_supported: ["read", "draft"], bearer_methods_supported: ["header"],
    }),
  );
}
const metadataPath = `/.well-known/oauth-authorization-server${AUTH_PATH}`;
discovery.get(metadataPath, async (c) => {
  const response = await connect.forward(c, new Request(`${c.env.APP_URL}${metadataPath}`));
  // The library also names an introspection address and DPoP tokens. This server accepts neither.
  return c.json(Object.fromEntries(Object.entries(await response.json<Record<string, unknown>>()).filter(([name]) => !/^(introspection|dpop)_/.test(name))));
});
