import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, mustBeRecent } from "../authentication/session";
import { authorize, mustHold, requireMember } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/people" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

/** Finds the person in this organization, then checks the permission against them. */
async function find(c: Context<AppEnv>, permission: contracts.Permission, personId: string) {
  const row = await service.findPerson(c.env.DB, c.get("access").orgId, personId);
  await authorize(c, permission, service.targetOf(row));
  return row;
}

export const people = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "People in the member register that I may see", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.personSchema)) }),
    async (c) => reply(c, await service.listPeople(c.env.DB, await mustHold(c, "person.read"))),
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Add a person", middleware: requireMember, request: { params: org, ...jsonBody(contracts.personInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const access = await authorize(c, "person.manage", {});
      const input = c.req.valid("json");
      if (input.membershipId) mustBeRecent(c.get("session"));
      return reply(c, await service.addPerson(c.env.DB, auditContext(c), access, input));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/import`, summary: "Add many people, or none when one is wrong", middleware: requireMember, request: { params: org, ...jsonBody(contracts.personImportSchema) }, responses: responds(z.object({ created: z.number() })) }),
    async (c) => reply(c, await service.importPeople(c.env.DB, auditContext(c), await authorize(c, "person.manage", {}), c.req.valid("json").people)),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/{id}`, summary: "One person, with teams, posts and attendance", middleware: requireMember, request: { params: one }, responses: responds(contracts.personDetailsSchema) }),
    async (c) => {
      const row = await find(c, "person.read", c.req.valid("param").id);
      return reply(c, await service.personDetails(c.env.DB, c.get("access"), row));
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}`, summary: "Change a person", middleware: requireMember, request: { params: one, ...jsonBody(contracts.personUpdateSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const row = await find(c, "person.manage", c.req.valid("param").id);
      const input = c.req.valid("json");
      // A linked account sees private fields and fees, and decides who may approve them.
      if (input.membershipId !== row.membership_id) mustBeRecent(c.get("session"));
      await service.updatePerson(c.env.DB, auditContext(c), c.get("access"), row, input);
      return reply(c, { done: true as const });
    },
  );
