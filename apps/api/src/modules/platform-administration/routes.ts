import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app";
import type { AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { jsonBody, responds, respondsPage } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { approveRecovery, listRecoveries, rejectRecovery } from "../authentication/recovery";
import { auditContext, mustBeRecent, requireSession } from "../authentication/session";
import * as announcements from "./announcements";
import * as people from "./people";
import * as service from "./service";

/** Platform administrators are separate from organization roles. Everyone else gets the answer for an address that does not exist. */
const requirePlatformAdmin: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSession(c, async () => {
    const admin = await c.env.DB.prepare("SELECT 1 FROM platform_admins WHERE user_id = ?").bind(c.get("session").userId).first();
    if (!admin) throw new AppError(404, "NOT_FOUND", "Not found.");
    await next();
  });
};
/** For every change. The recent check comes second, so it does not tell anyone else that the address exists. */
const requirePlatformAdminRecentCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requirePlatformAdmin(c, async () => {
    mustBeRecent(c.get("session"));
    await next();
  });
};

const recoveries = "/platform/account-recoveries" as const;
const params = z.object({ id: z.string().max(64) });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const replyPage = <T>(c: Context<AppEnv>, page: { items: T[]; nextCursor: string | null }) =>
  c.json({ data: page.items, meta: { requestId: c.get("requestId"), nextCursor: page.nextCursor } }, 200);
const done = { done: true as const };

const read = <const P extends string, R extends z.ZodType>(path: P, summary: string, data: R) =>
  createRoute({ method: "get", path, summary, middleware: requirePlatformAdmin, responses: responds(data) });
const readOne = <const P extends string, R extends z.ZodType>(path: P, summary: string, data: R) =>
  createRoute({ method: "get", path, summary, middleware: requirePlatformAdmin, request: { params }, responses: responds(data) });
const readPage = <const P extends string, Q extends z.ZodObject, R extends z.ZodType>(path: P, summary: string, query: Q, item: R) =>
  createRoute({ method: "get", path, summary, middleware: requirePlatformAdmin, request: { query }, responses: respondsPage(item) });
/** Changes the record with this ID. */
const changeWith = <const P extends string, B extends z.ZodType, R extends z.ZodType>(path: P, summary: string, body: B, data: R) =>
  createRoute({ method: "post", path, summary, middleware: requirePlatformAdminRecentCheck, request: { params, ...jsonBody(body) }, responses: responds(data) });
const change = <const P extends string, B extends z.ZodType>(path: P, summary: string, body: B) => changeWith(path, summary, body, contracts.doneSchema);
const add = <const P extends string, B extends z.ZodType, R extends z.ZodType>(path: P, summary: string, body: B, data: R) =>
  createRoute({ method: "post", path, summary, middleware: requirePlatformAdminRecentCheck, request: jsonBody(body), responses: responds(data) });
/** Stops something, with nothing to fill in. */
const stop = <const P extends string>(path: P, summary: string) =>
  createRoute({ method: "post", path, summary, middleware: requirePlatformAdminRecentCheck, request: { params }, responses: responds(contracts.doneSchema) });

/** Database, audit details and administrator: what every change needs. */
const by = (c: Context<AppEnv>): [D1Database, AuditContext, string] => [c.env.DB, auditContext(c), c.get("session").userId];

const recovery = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(read(recoveries, "Open 2FA reset requests", contracts.recoveryListSchema), async (c) => reply(c, await listRecoveries(c.env.DB)))
  .openapi(change(`${recoveries}/{id}/approve`, "Approve a 2FA reset", contracts.recoveryDecisionSchema), async (c) => {
    await approveRecovery(c.env, auditContext(c), c.get("session").userId, c.req.valid("param").id, c.req.valid("json").evidenceNote);
    return reply(c, done);
  })
  .openapi(stop(`${recoveries}/{id}/reject`, "Reject or stop a 2FA reset"), async (c) => {
    await rejectRecovery(...by(c), c.req.valid("param").id);
    return reply(c, done);
  });

const organizations = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(read("/platform/overview", "Counts, trends and health", contracts.platformOverviewSchema), async (c) => reply(c, await service.overview(c.env.DB)))
  .openapi(
    readPage("/platform/organizations", "Organizations, without their financial data", contracts.platformOrganizationQuerySchema, contracts.platformOrganizationSchema),
    async (c) => replyPage(c, await service.listOrganizations(c.env.DB, c.req.valid("query"))),
  )
  .openapi(readOne("/platform/organizations/{id}", "One organization, its plan and usage", contracts.platformOrganizationDetailsSchema), async (c) =>
    reply(c, await service.getOrganizationDetails(c.env.DB, c.req.valid("param").id)),
  )
  .openapi(change("/platform/organizations/{id}/status", "Suspend or activate an organization", contracts.platformStatusSchema), async (c) => {
    await service.setOrganizationStatus(...by(c), c.req.valid("param").id, c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(change("/platform/organizations/{id}/plan", "Change an organization's plan", contracts.planChangeSchema), async (c) => {
    await service.setOrganizationPlan(...by(c), c.req.valid("param").id, c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(read("/platform/plans", "Plans", z.array(contracts.planSchema)), async (c) => reply(c, await service.listPlans(c.env.DB)))
  .openapi(
    createRoute({
      method: "put", path: "/platform/plans/{key}", summary: "Create or replace a plan", middleware: requirePlatformAdminRecentCheck,
      request: { params: contracts.planKeySchema, ...jsonBody(contracts.planInputSchema) }, responses: responds(contracts.doneSchema),
    }),
    async (c) => {
      await service.savePlan(...by(c), c.req.valid("param").key, c.req.valid("json"));
      return reply(c, done);
    },
  )
  .openapi(
    readPage("/platform/audit-logs", "What administrators did, and account security events", contracts.platformAuditQuerySchema, contracts.platformAuditEventSchema),
    async (c) => replyPage(c, await service.listEvents(c.env.DB, c.req.valid("query"))),
  );

const users = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(readPage("/platform/users", "Users", contracts.platformUserQuerySchema, contracts.platformUserSchema), async (c) =>
    replyPage(c, await people.listUsers(c.env.DB, c.req.valid("query"))),
  )
  .openapi(readOne("/platform/users/{id}", "One user, their organizations and sessions", contracts.platformUserDetailsSchema), async (c) =>
    reply(c, await people.getUser(c.env.DB, c.req.valid("param").id)),
  )
  .openapi(change("/platform/users/{id}/status", "Deactivate or reactivate a user", contracts.platformUserStatusSchema), async (c) => {
    await people.setUserStatus(...by(c), c.req.valid("param").id, c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(changeWith("/platform/users/{id}/end-sessions", "Sign a user out everywhere, and stop their API keys and connected apps", contracts.reasonSchema, contracts.signedOutSchema), async (c) =>
    reply(c, { ...done, ...(await people.endSessions(...by(c), c.req.valid("param").id, c.req.valid("json").reason)) }),
  )
  .openapi(read("/platform/administrators", "Platform administrators", z.array(contracts.platformAdministratorSchema)), async (c) =>
    reply(c, await people.listAdministrators(c.env.DB)),
  )
  .openapi(add("/platform/administrators", "Add an administrator", contracts.platformAdministratorInputSchema, contracts.doneSchema), async (c) => {
    await people.addAdministrator(...by(c), c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(change("/platform/administrators/{id}/remove", "Remove an administrator, by user ID", contracts.reasonSchema), async (c) => {
    await people.removeAdministrator(...by(c), c.req.valid("param").id, c.req.valid("json").reason);
    return reply(c, done);
  });

const notices = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(readPage("/platform/announcements", "Platform announcements", contracts.pageQuerySchema, contracts.platformAnnouncementSchema), async (c) =>
    replyPage(c, await announcements.listAnnouncements(c.env.DB, c.req.valid("query"))),
  )
  .openapi(add("/platform/announcements", "Tell everyone, or one organization, something", contracts.platformAnnouncementInputSchema, contracts.createdSchema), async (c) =>
    reply(c, await announcements.addAnnouncement(...by(c), c.req.valid("json"))),
  )
  .openapi(stop("/platform/announcements/{id}/end", "Stop showing an announcement"), async (c) => {
    await announcements.endAnnouncement(...by(c), c.req.valid("param").id);
    return reply(c, done);
  });

export const platformAdministration = new OpenAPIHono<AppEnv>().route("/", recovery).route("/", organizations).route("/", users).route("/", notices);
