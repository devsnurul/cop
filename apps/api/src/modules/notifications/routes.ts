import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, requireSession } from "../authentication/session";
import { authorize, requireMember } from "../authorization/access";
import { currentAnnouncements } from "../platform-administration/announcements";
import * as service from "./service";

const org = z.object({ orgId: z.string().max(64) });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const notificationRoutes = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(createRoute({ method: "get", path: "/notifications", summary: "My notifications", middleware: requireSession, responses: responds(contracts.notificationListSchema) }), async (c) =>
    reply(c, await service.listNotifications(c.env.DB, c.get("session").userId)))
  .openapi(createRoute({ method: "post", path: "/notifications/read", summary: "Mark all as read", middleware: requireSession, responses: responds(contracts.doneSchema) }), async (c) => {
    await service.markAllRead(c.env.DB, c.get("session").userId);
    return reply(c, { done: true as const });
  })
  .openapi(createRoute({ method: "get", path: "/notifications/preferences", summary: "What is also sent by email", middleware: requireSession, responses: responds(contracts.notificationPreferencesSchema) }), async (c) =>
    reply(c, await service.getPreferences(c.env.DB, c.get("session").userId)))
  .openapi(
    createRoute({ method: "put", path: "/notifications/preferences", summary: "Choose what is also sent by email", middleware: requireSession, request: jsonBody(contracts.notificationPreferencesSchema), responses: responds(contracts.doneSchema) }),
    async (c) => {
      await service.setPreferences(c.env.DB, c.get("session").userId, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  )
  .openapi(createRoute({ method: "get", path: "/announcements", summary: "Platform announcements to show me now", middleware: requireSession, responses: responds(z.array(contracts.currentAnnouncementSchema)) }), async (c) =>
    reply(c, await currentAnnouncements(c.env.DB, c.get("session").userId)))
  .openapi(
    createRoute({ method: "get", path: "/organizations/{orgId}/announcements", summary: "Announcements", middleware: requireMember, request: { params: org }, responses: responds(contracts.announcementListSchema) }),
    async (c) => reply(c, await service.listAnnouncements(c.env.DB, c.get("access").orgId)),
  )
  .openapi(
    createRoute({ method: "post", path: "/organizations/{orgId}/announcements", summary: "Tell every member something", middleware: requireMember, request: { params: org, ...jsonBody(contracts.announcementSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.announce(c.env.DB, auditContext(c), await authorize(c, "organization.update", {}), c.req.valid("json"))),
  );
