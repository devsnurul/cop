import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, requireSession } from "../authentication/session";
import { authorize, requireMember, requireMemberRecentCheck } from "../authorization/access";
import * as applications from "./applications";
import { listMembers, setMemberStatus } from "./members";

const id = z.string().max(64);
const org = z.object({ orgId: id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };
const { doneSchema } = contracts;

/** For applicants, who are not members yet. */
const mine = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: "/membership-applications", summary: "My applications", middleware: requireSession, responses: responds(z.array(contracts.applicationSchema)) }),
    async (c) => reply(c, await applications.listApplications(c.env.DB, { userId: c.get("session").userId })),
  )
  .openapi(
    createRoute({ method: "post", path: "/membership-applications", summary: "Apply to an organization", middleware: requireSession, request: jsonBody(contracts.applySchema), responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await applications.apply(c.env.DB, auditContext(c), c.get("session"), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "post", path: "/membership-applications/{id}/answer", summary: "Answer a question", middleware: requireSession, request: { params: z.object({ id }), ...jsonBody(contracts.messageSchema) }, responses: responds(doneSchema) }),
    async (c) => {
      await applications.answer(c.env.DB, auditContext(c), c.get("session").userId, c.req.valid("param").id, c.req.valid("json").message);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/membership-applications/{id}/withdraw", summary: "Withdraw my application", middleware: requireSession, request: { params: z.object({ id }) }, responses: responds(doneSchema) }),
    async (c) => {
      await applications.withdraw(c.env.DB, auditContext(c), c.get("session").userId, c.req.valid("param").id);
      return reply(c, done);
    },
  );

const inside = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: "/organizations/{orgId}/membership-applications", summary: "Open applications", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.applicationSchema)) }),
    async (c) => {
      const { orgId } = await authorize(c, "application.read", {});
      return reply(c, await applications.listApplications(c.env.DB, { orgId }));
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/organizations/{orgId}/membership-applications/{id}/request-information", summary: "Ask the applicant a question", middleware: requireMember, request: { params: org.extend({ id }), ...jsonBody(contracts.messageSchema) }, responses: responds(doneSchema) }),
    async (c) => {
      const params = c.req.valid("param");
      const access = await authorize(c, "application.update", { resourceId: params.id });
      await applications.requestInformation(c.env.DB, auditContext(c), access, params.id, c.req.valid("json").message);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "get", path: "/organizations/{orgId}/memberships", summary: "Members", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.memberSchema)) }),
    async (c) => {
      const { orgId } = await authorize(c, "member.read", {});
      return reply(c, await listMembers(c.env.DB, orgId));
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/organizations/{orgId}/memberships/{id}/status", summary: "Suspend, reactivate or end a membership", middleware: requireMemberRecentCheck, request: { params: org.extend({ id }), ...jsonBody(contracts.memberStatusSchema) }, responses: responds(doneSchema) }),
    async (c) => {
      const params = c.req.valid("param");
      const access = await authorize(c, "member.update", { resourceId: params.id });
      const { status, reason } = c.req.valid("json");
      await setMemberStatus(c.env.DB, auditContext(c), access, params.id, status, reason);
      return reply(c, done);
    },
  );

export const membership = new OpenAPIHono<AppEnv>().route("/", mine).route("/", inside);
