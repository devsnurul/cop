import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app";
import { AppError } from "../../platform/errors";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { approveRecovery, listRecoveries, rejectRecovery } from "../authentication/recovery";
import { listOrganizations, overview, setOrganizationStatus } from "./service";
import { auditContext, requireRecentCheck } from "../authentication/session";

/** Platform administrators are separate from organization roles and always need a recent 2FA code. */
const requirePlatformAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireRecentCheck(c, async () => {
    const session = c.get("session");
    const admin = await c.env.DB.prepare("SELECT 1 FROM platform_admins WHERE user_id = ?").bind(session.userId).first();
    if (!admin) throw new AppError(404, "NOT_FOUND", "Not found.");
    if (!session.mfaEnabled) throw new AppError(403, "MFA_SETUP_REQUIRED", "Turn on 2FA to continue.");
    await next();
  });
};

const base = "/platform/account-recoveries" as const;
const params = z.object({ id: z.string().max(64) });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };

export const platformAdministration = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Open 2FA reset requests", middleware: requirePlatformAdmin, responses: responds(contracts.recoveryListSchema) }),
    async (c) => reply(c, await listRecoveries(c.env.DB)),
  )
  .openapi(
    createRoute({
      method: "post", path: `${base}/{id}/approve`, summary: "Approve a 2FA reset", middleware: requirePlatformAdmin,
      request: { params, ...jsonBody(contracts.recoveryDecisionSchema) }, responses: responds(contracts.doneSchema),
    }),
    async (c) => {
      await approveRecovery(c.env, auditContext(c), c.get("session").userId, c.req.valid("param").id, c.req.valid("json").evidenceNote);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/reject`, summary: "Reject or stop a 2FA reset", middleware: requirePlatformAdmin, request: { params }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await rejectRecovery(c.env.DB, auditContext(c), c.get("session").userId, c.req.valid("param").id);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/platform/overview", summary: "Counts and delivery health", middleware: requirePlatformAdmin, responses: responds(contracts.platformOverviewSchema) }),
    async (c) => reply(c, await overview(c.env.DB)),
  )
  .openapi(
    createRoute({ method: "get", path: "/platform/organizations", summary: "Organizations, without their financial data", middleware: requirePlatformAdmin, responses: responds(z.array(contracts.platformOrganizationSchema)) }),
    async (c) => reply(c, await listOrganizations(c.env.DB)),
  )
  .openapi(
    createRoute({
      method: "post", path: "/platform/organizations/{id}/status", summary: "Suspend or activate an organization", middleware: requirePlatformAdmin,
      request: { params, ...jsonBody(contracts.platformStatusSchema) }, responses: responds(contracts.doneSchema),
    }),
    async (c) => {
      await setOrganizationStatus(c.env.DB, auditContext(c), c.get("session").userId, c.req.valid("param").id, c.req.valid("json"));
      return reply(c, done);
    },
  );
