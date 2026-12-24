import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/committee" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const committee = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Committee, now and in the past", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.committeePostSchema)) }),
    async (c) => reply(c, await service.listPosts(c.env.DB, await mustHold(c, "committee.read"))),
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Give someone a post", middleware: requireMember, request: { params: org, ...jsonBody(contracts.committeeInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.addPost(c.env.DB, auditContext(c), await authorize(c, "committee.manage", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/{id}/end`, summary: "End a term", middleware: requireMember, request: { params: org.extend({ id }), ...jsonBody(contracts.committeeEndSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      const access = await authorize(c, "committee.manage", { resourceId: id, ownerId: null });
      await service.endPost(c.env.DB, auditContext(c), access, id, c.req.valid("json").endsOn);
      return reply(c, { done: true as const });
    },
  );
