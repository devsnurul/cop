import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, requireSession } from "../authentication/session";
import { authorize, requireMember, requireMemberRecentCheck } from "../authorization/access";
import { sendTest } from "./deliver";
import * as service from "./service";

const org = z.object({ orgId: z.string().max(64) });
const one = org.extend({ channel: z.enum(contracts.MESSAGE_CHANNELS) });
const base = "/organizations/{orgId}/message-services" as const;
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };

export const messages = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(createRoute({ method: "get", path: base, summary: "Email and SMS services, and the last messages", middleware: requireMember, request: { params: org }, responses: responds(contracts.messageServicesSchema) }), async (c) => {
    const { orgId } = await authorize(c, "organization.update", {});
    return reply(c, await service.overview(c.env.DB, orgId));
  })
  .openapi(
    createRoute({ method: "put", path: `${base}/{channel}`, summary: "Connect or change a service", middleware: requireMemberRecentCheck, request: { params: one, ...jsonBody(contracts.messageServiceInputSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await service.saveService(c.env, auditContext(c), await authorize(c, "organization.update", {}), c.req.valid("param").channel, c.req.valid("json"));
      return reply(c, done);
    },
  )
  .openapi(createRoute({ method: "delete", path: `${base}/{channel}`, summary: "Disconnect a service and delete its key", middleware: requireMemberRecentCheck, request: { params: one }, responses: responds(contracts.doneSchema) }), async (c) => {
    await service.removeService(c.env.DB, auditContext(c), await authorize(c, "organization.update", {}), c.req.valid("param").channel);
    return reply(c, done);
  })
  .openapi(createRoute({ method: "post", path: `${base}/{channel}/test`, summary: "Send a test message to myself", middleware: requireMemberRecentCheck, request: { params: one }, responses: responds(contracts.doneSchema) }), async (c) => {
    const { orgId, userId } = await authorize(c, "organization.update", {});
    await sendTest(c.env, orgId, c.req.valid("param").channel, userId);
    return reply(c, done);
  })
  .openapi(createRoute({ method: "get", path: "/notifications/channels", summary: "How I can be reached outside the app", middleware: requireSession, responses: responds(contracts.myChannelsSchema) }), async (c) =>
    reply(c, await service.myChannels(c.env, c.get("session").userId)))
  .openapi(createRoute({ method: "put", path: "/notifications/phone", summary: "Save or remove my number for SMS", middleware: requireSession, request: jsonBody(contracts.phoneInputSchema), responses: responds(contracts.doneSchema) }), async (c) => {
    await service.setPhone(c.env.DB, c.get("session").userId, c.req.valid("json").phone);
    return reply(c, done);
  });
