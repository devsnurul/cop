import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, requireMember, requireMemberRecentCheck } from "./access";
import * as service from "./service";

const base = "/organizations/{orgId}/permissions" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const member = org.extend({ membershipId: id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };

const read = <const P extends string, Q extends z.ZodObject, R extends z.ZodType>(path: P, summary: string, params: Q, data: R) =>
  createRoute({ method: "get", path, summary, middleware: requireMember, request: { params }, responses: responds(data) });
const write = <const M extends "post" | "put", const P extends string, Q extends z.ZodObject, B extends z.ZodType>(
  method: M, path: P, summary: string, params: Q, body: B,
) =>
  createRoute({
    method, path, summary, middleware: requireMemberRecentCheck,
    request: { params, ...jsonBody(body) }, responses: responds(contracts.createdSchema),
  });
const remove = <const P extends string, Q extends z.ZodObject>(path: P, summary: string, params: Q) =>
  createRoute({ method: "delete", path, summary, middleware: requireMemberRecentCheck, request: { params }, responses: responds(contracts.doneSchema) });

const roles = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(read(`${base}/me`, "What I may do here", org, z.array(contracts.ruleSchema)), (c) => reply(c, [...c.get("access").rules]))
  .openapi(read(`${base}/roles`, "Roles", org, z.array(contracts.roleSchema)), async (c) => {
    const { orgId } = await authorize(c, "role.read", {});
    return reply(c, await service.listRoles(c.env.DB, orgId));
  })
  .openapi(write("post", `${base}/roles`, "Create a custom role", org, contracts.roleInputSchema), async (c) => {
    const access = await authorize(c, "role.manage", {});
    return reply(c, await service.saveRole(c.env.DB, auditContext(c), access, c.req.valid("json")));
  })
  .openapi(write("put", `${base}/roles/{roleId}`, "Replace a custom role", org.extend({ roleId: id }), contracts.roleInputSchema), async (c) => {
    const { roleId } = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: roleId });
    return reply(c, await service.saveRole(c.env.DB, auditContext(c), access, c.req.valid("json"), roleId));
  })
  .openapi(remove(`${base}/roles/{roleId}`, "Delete a custom role", org.extend({ roleId: id })), async (c) => {
    const { roleId } = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: roleId });
    await service.deleteRole(c.env.DB, auditContext(c), access, roleId);
    return reply(c, done);
  });

const members = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(read(`${base}/members/{membershipId}`, "A member's roles and grants", member, contracts.memberAccessSchema), async (c) => {
    const { membershipId } = c.req.valid("param");
    const { orgId } = await authorize(c, "role.read", { resourceId: membershipId });
    return reply(c, await service.getMemberAccess(c.env.DB, orgId, membershipId));
  })
  .openapi(write("post", `${base}/members/{membershipId}/roles`, "Give a role", member, contracts.assignRoleSchema), async (c) => {
    const { membershipId } = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: membershipId });
    return reply(c, await service.assignRole(c.env.DB, auditContext(c), access, membershipId, c.req.valid("json")));
  })
  .openapi(remove(`${base}/members/{membershipId}/roles/{id}`, "Take a role away", member.extend({ id })), async (c) => {
    const params = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: params.membershipId });
    await service.removeRole(c.env.DB, auditContext(c), access, params.membershipId, params.id);
    return reply(c, done);
  })
  .openapi(write("post", `${base}/members/{membershipId}/grants`, "Allow or deny one permission", member, contracts.grantInputSchema), async (c) => {
    const { membershipId } = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: membershipId });
    return reply(c, await service.addGrant(c.env.DB, auditContext(c), access, membershipId, c.req.valid("json")));
  })
  .openapi(remove(`${base}/members/{membershipId}/grants/{id}`, "Remove a grant", member.extend({ id })), async (c) => {
    const params = c.req.valid("param");
    const access = await authorize(c, "role.manage", { resourceId: params.membershipId });
    await service.removeGrant(c.env.DB, auditContext(c), access, params.membershipId, params.id);
    return reply(c, done);
  });

export const authorization = new OpenAPIHono<AppEnv>().route("/", roles).route("/", members);
