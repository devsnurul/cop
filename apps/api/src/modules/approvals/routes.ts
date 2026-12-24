import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, loadRules, requireMember, requireMemberRecentCheck } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/approvals" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };
const PRIVATE = new Set<contracts.Operation>(["membership_application", "due_payment", "due_waiver", "club_money", "club_money_reversal"]);

const write = <const P extends string, Q extends z.ZodObject, B extends z.ZodType, R extends z.ZodType>(path: P, summary: string, params: Q, body: B, data: R) =>
  createRoute({ method: "post", path, summary, middleware: requireMemberRecentCheck, request: { params, ...jsonBody(body) }, responses: responds(data) });

export const approvals = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({
      method: "get", path: base, summary: "Requests I created or may decide", middleware: requireMember,
      request: { params: org, query: z.object({ status: contracts.approvalRequestSchema.shape.status.default("pending") }) },
      responses: responds(contracts.approvalListSchema),
    }),
    async (c) => {
      const access = c.get("access");
      // A key has no permission to approve, but it may show what waits for its owner.
      const rules = c.get("credential") ? await loadRules(c.env.DB, access.orgId, access.membershipId) : access.rules;
      const requests = await service.listRequests(c.env.DB, { ...access, rules }, c.req.valid("query").status);
      // What applicants wrote, and who owes a club what, is for the people who decide, not for scripts and AI apps.
      return reply(c, c.get("credential") ? requests.map((r) => (PRIVATE.has(r.operation) ? { ...r, payload: {} } : r)) : requests);
    },
  )
  .openapi(write(`${base}/{id}/decide`, "Approve or reject", one, contracts.decisionSchema, contracts.decisionResultSchema), async (c) =>
    reply(c, { status: await service.decideRequest(c.env.DB, auditContext(c), c.get("access"), c.req.valid("param").id, c.req.valid("json")) }),
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/cancel`, summary: "Withdraw my request", middleware: requireMember, request: { params: one }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await service.cancelRequest(c.env.DB, auditContext(c), c.get("access"), c.req.valid("param").id);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/policies`, summary: "Policies in force", middleware: requireMember, request: { params: org }, responses: responds(contracts.policyListSchema) }),
    async (c) => {
      const { orgId } = await authorize(c, "approval_policy.read", {});
      return reply(c, await service.listPolicies(c.env.DB, orgId));
    },
  )
  .openapi(write(`${base}/policies`, "Ask to change a policy", org, contracts.policyChangeSchema, contracts.createdSchema), async (c) => {
    const { orgId, userId } = await authorize(c, "approval_policy.create", {});
    const payload = c.req.valid("json");
    await service.mustHaveRoles(c.env.DB, orgId, payload.tiers);
    const request = await service.prepareRequest(c.env.DB, auditContext(c), { orgId, operation: "approval_policy", payload, createdBy: userId });
    await c.env.DB.batch(request.statements);
    return reply(c, { id: request.id });
  })
  .openapi(write(`${base}/security`, "Ask to change the 2FA rule", org, contracts.securityChangeSchema, contracts.createdSchema), async (c) => {
    const { orgId, userId } = await authorize(c, "approval_policy.create", {});
    const request = await service.prepareRequest(c.env.DB, auditContext(c), {
      orgId, operation: "organization_security", payload: c.req.valid("json"), createdBy: userId,
    });
    await c.env.DB.batch(request.statements);
    return reply(c, { id: request.id });
  })
  .openapi(
    createRoute({ method: "get", path: `${base}/delegations`, summary: "Delegations from me and to me", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.delegationSchema)) }),
    async (c) => reply(c, await service.listDelegations(c.env.DB, c.get("access"))),
  )
  .openapi(write(`${base}/delegations`, "Let someone decide for me", org, contracts.delegationInputSchema, contracts.createdSchema), async (c) =>
    reply(c, await service.addDelegation(c.env.DB, auditContext(c), c.get("access"), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "delete", path: `${base}/delegations/{id}`, summary: "End a delegation", middleware: requireMember, request: { params: one }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await service.removeDelegation(c.env.DB, auditContext(c), c.get("access"), c.req.valid("param").id);
      return reply(c, done);
    },
  );
