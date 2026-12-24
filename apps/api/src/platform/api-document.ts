import type { apiKeyInputSchema, contributionInputSchema, expenseInputSchema, mobileTokenRequestSchema } from "@cop/contracts";
import type { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "../app";
import { keyScopeOf } from "../modules/authentication/credentials";

const DESCRIPTION = `The API behind the Joint Venture website, for the mobile app, scripts and AI tools. Start with docs/api-guide.md in the repository.

**Signing in.** The website uses a cookie. Everything else sends \`Authorization: Bearer <token>\`, with either a session token from the mobile sign-in or an API key (\`jvk_…\`). An API key works in one organization and only on the operations marked with \`x-api-key-scope\`. When a bearer token is sent, cookies are ignored.

**Money** is a whole number of poisha as text: \`"150050"\` is 1,500.50 taka. **Units** are millionths as text: \`"12500000"\` is 12.5 units. Never use floating point for either.

**Answers** are \`{ data, meta: { requestId } }\` or \`{ error: { code, message, fields }, meta }\`. Decide on \`error.code\`; the message is for people.

**Recent check.** Sensitive operations answer \`STEP_UP_REQUIRED\` when the person was last checked more than five minutes ago.

**AI tools** connect to \`/api/v1/mcp\` (Model Context Protocol), with an API key or through OAuth 2.1.`;

/** The operations that need nobody to be signed in. A test compares this with what the routes really do. */
const PUBLIC = new Set([
  "GET /health", "GET /auth/providers", "POST /auth/register", "POST /auth/verify-email", "POST /auth/login", "POST /auth/password/forgot", "POST /auth/password/reset",
  "POST /auth/google/start", "POST /auth/mfa/lost/stop", "POST /auth/email-change/confirm", "POST /auth/email-change/cancel", "POST /auth/mobile/token",
]);

const EXAMPLES: Record<string, object> = {
  "POST /organizations/{orgId}/api-keys": { name: "Monthly report script", scope: "read", expiresAt: "2027-06-30T00:00:00.000Z" } satisfies z.input<typeof apiKeyInputSchema>,
  "POST /organizations/{orgId}/contributions": {
    poolId: "FUND_ID", shareholderId: "SHAREHOLDER_ID", amount: "5000000", receivedOn: "2026-12-01", method: "bank_transfer", reference: "TRX-20261201-01",
  } satisfies z.input<typeof contributionInputSchema>,
  "POST /organizations/{orgId}/expenses": { poolId: "FUND_ID", amount: "150050", date: "2026-12-01", description: "Office rent for December" } satisfies z.input<typeof expenseInputSchema>,
  "POST /auth/mobile/token": {
    code: "CODE_FROM_THE_REDIRECT", codeVerifier: "THE_RANDOM_TEXT_THE_APP_MADE_BEFORE_IT_OPENED_THE_BROWSER", redirectUri: "jointventure://signed-in",
  } satisfies z.input<typeof mobileTokenRequestSchema>,
};

const TAGS: [prefix: RegExp, tag: string][] = [
  [/^\/health/, "Status"],
  [/^\/auth\/(mobile|connect)/, "Mobile and AI sign-in"],
  [/^\/(auth|users)\//, "Account"],
  [/^\/platform\//, "Platform administration"],
  [/\/(api-keys|connected-apps)/, "API keys and connected apps"],
  [/\/(memberships|membership-applications|invitations)|^\/invitations/, "Members"],
  [/\/permissions/, "Roles and permissions"],
  [/\/approvals/, "Approvals"],
  [/\/(shareholders|documents|ownership)(?!.*\/reports)/, "Shareholders and documents"],
  [/\/(accounting)/, "Accounting"],
  [/\/(reports|analytics|audit-logs)/, "Reports"],
  [/\/(notifications|announcements)/, "Notifications"],
  [/\/(people|committee)/, "Member register and committee"],
  [/\/(fee-plans|dues|club-money)/, "Club fees and money"],
  [/\/(events|teams)/, "Events and teams"],
  [/^\/organizations(\/\{orgId\})?$/, "Organizations"],
  [/./, "Funds and investments"],
];
const PREFIX = "/api/v1";
const PLACE = /[{](\w+)[}]/g;

type Operation = { requestBody?: { content?: Record<string, { example?: unknown }> } } & Record<string, unknown>;

/** Adds what the route definitions do not say: who may call each operation, its group, and examples. */
export function describeApi(app: OpenAPIHono<AppEnv>, url: string) {
  const document = app.getOpenAPI31Document({ openapi: "3.1.0", info: { title: "Joint Venture API", version: "1.3.0", description: DESCRIPTION }, servers: [{ url }] });
  for (const [path, methods] of Object.entries(document.paths ?? {})) {
    const short = path.replace(PREFIX, "");
    for (const [method, value] of Object.entries(methods)) {
      const operation = value as Operation;
      const name = `${method.toUpperCase()} ${short}`;
      const scope = keyScopeOf(`${method.toUpperCase()} ${path.replaceAll(PLACE, ":$1")}`);
      const example = EXAMPLES[name];
      const body = operation.requestBody?.content?.["application/json"];
      if (example && body) body.example = example;
      Object.assign(operation, {
        tags: [TAGS.find(([prefix]) => prefix.test(short))?.[1]],
        security: PUBLIC.has(name) ? [] : [{ cookie: [] }, { bearer: [] }],
        ...(scope ? { "x-api-key-scope": scope } : {}),
      });
    }
  }
  return {
    ...document,
    tags: [...new Set(TAGS.map(([, name]) => name))].map((name) => ({ name })),
    components: {
      ...document.components,
      securitySchemes: {
        cookie: { type: "apiKey", in: "cookie", name: "__Host-cop.session_token", description: "Set by the website when a person signs in. Changes also need the site's own Origin header." },
        bearer: { type: "http", scheme: "bearer", description: "A session token from the mobile sign-in, or an API key that starts with jvk_. A key works only where x-api-key-scope is given, and \"draft\" needs a key that may draft requests." },
      },
    },
  };
}
