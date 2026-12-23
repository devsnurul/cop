import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember, requireMemberRecentCheck } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/shareholders" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

/** Finds the record in this organization, then checks the permission against it. */
async function find(c: Context<AppEnv>, permission: contracts.Permission, shareholderId: string) {
  const row = await service.findShareholder(c.env.DB, c.get("access").orgId, shareholderId);
  await authorize(c, permission, service.targetOf(row));
  return row;
}

export const shareholders = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Shareholders I may see", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.shareholderSchema)) }),
    async (c) => {
      const access = await mustHold(c, "shareholder.read");
      return reply(c, await service.listShareholders(c.env.DB, access));
    },
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Register a shareholder", middleware: requireMemberRecentCheck, request: { params: org, ...jsonBody(contracts.shareholderInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const access = await authorize(c, "shareholder.create", {});
      return reply(c, await service.registerShareholder(c.env.DB, auditContext(c), access, c.req.valid("json")));
    },
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/{id}`, summary: "One shareholder", middleware: requireMember, request: { params: one }, responses: responds(contracts.shareholderDetailsSchema) }),
    async (c) => {
      const row = await find(c, "shareholder.read", c.req.valid("param").id);
      return reply(c, await service.getDetails(c.env.DB, auditContext(c), c.get("access"), row));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/representatives`, summary: "Add a nominee or authorized person", middleware: requireMemberRecentCheck, request: { params: one, ...jsonBody(contracts.representativeInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const row = await find(c, "shareholder.update", c.req.valid("param").id);
      return reply(c, await service.addRepresentative(c.env.DB, auditContext(c), c.get("access"), row.id, c.req.valid("json")));
    },
  )
  .openapi(
    createRoute({ method: "delete", path: `${base}/{id}/representatives/{representativeId}`, summary: "End a representative", middleware: requireMemberRecentCheck, request: { params: one.extend({ representativeId: id }) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const params = c.req.valid("param");
      const row = await find(c, "shareholder.update", params.id);
      await service.endRepresentative(c.env.DB, auditContext(c), c.get("access"), row.id, params.representativeId);
      return reply(c, { done: true as const });
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/agreements`, summary: "Record a signed agreement", middleware: requireMember, request: { params: one, ...jsonBody(contracts.agreementInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const row = await find(c, "shareholder.update", c.req.valid("param").id);
      return reply(c, await service.addAgreement(c.env.DB, auditContext(c), c.get("access"), row.id, c.req.valid("json")));
    },
  );
