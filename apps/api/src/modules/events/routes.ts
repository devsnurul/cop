import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/events" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = (c: Context<AppEnv>) => reply(c, { done: true as const });
const manage = (c: Context<AppEnv>, eventId: string) => authorize(c, "event.manage", { resourceId: eventId, ownerId: null });

export const events = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Events by start time, from 30 days ago unless `from` is given, at most 200", middleware: requireMember, request: { params: org, query: contracts.eventQuerySchema }, responses: responds(z.array(contracts.clubEventSchema)) }),
    async (c) => reply(c, await service.listEvents(c.env.DB, await mustHold(c, "event.read"), c.req.valid("query"))),
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Plan an event, once or every week. The answer has the first one", middleware: requireMember, request: { params: org, ...jsonBody(contracts.newEventSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.createEvent(c.env.DB, auditContext(c), await authorize(c, "event.manage", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/{id}`, summary: "One event. The people are only for those who manage events", middleware: requireMember, request: { params: one }, responses: responds(contracts.clubEventDetailsSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      return reply(c, await service.getEvent(c.env.DB, await authorize(c, "event.read", { resourceId: id, ownerId: null }), id));
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}`, summary: "Change an event", middleware: requireMember, request: { params: one, ...jsonBody(contracts.eventInputSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      await service.updateEvent(c.env.DB, auditContext(c), await manage(c, id), id, c.req.valid("json"));
      return done(c);
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/cancel`, summary: "Cancel an event", middleware: requireMember, request: { params: one }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      await service.cancelEvent(c.env.DB, auditContext(c), await manage(c, id), id);
      return done(c);
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}/attendance`, summary: "Record who came", middleware: requireMember, request: { params: one, ...jsonBody(contracts.attendanceSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      await service.saveAttendance(c.env.DB, auditContext(c), await manage(c, id), id, c.req.valid("json"));
      return done(c);
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}/result`, summary: "Record the score of a match", middleware: requireMember, request: { params: one, ...jsonBody(contracts.matchResultSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      await service.saveResult(c.env.DB, auditContext(c), await manage(c, id), id, c.req.valid("json"));
      return done(c);
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/reply`, summary: "Say whether I come", middleware: requireMember, request: { params: one, ...jsonBody(contracts.replySchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      const access = await authorize(c, "event.read", { resourceId: id, ownerId: null });
      await service.replyToEvent(c.env.DB, auditContext(c), access, id, c.req.valid("json"));
      return done(c);
    },
  );
