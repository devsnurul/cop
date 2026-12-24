import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext, requireRecentCheck, requireSession } from "../authentication/session";
import { authorize, requireMember } from "../authorization/access";
import * as service from "./service";

const params = z.object({ orgId: z.string().max(64) });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const organizations = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: "/organizations", summary: "My organizations", middleware: requireSession, responses: responds(z.array(contracts.myOrganizationSchema)) }),
    async (c) => {
      const mine = await service.listMine(c.env.DB, c.get("session").userId);
      const credential = c.get("credential");
      return reply(c, credential ? mine.filter((o) => o.id === credential.orgId) : mine);
    },
  )
  .openapi(
    createRoute({ method: "post", path: "/organizations", summary: "Create an organization", middleware: requireRecentCheck, request: jsonBody(contracts.createOrganizationSchema), responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.openOrganization(c.env.DB, auditContext(c), { ...c.req.valid("json"), ownerId: c.get("session").userId })),
  )
  .openapi(
    createRoute({ method: "get", path: "/organizations/{orgId}", summary: "One organization", middleware: requireMember, request: { params }, responses: responds(contracts.organizationDetailsSchema) }),
    async (c) => reply(c, await service.getOrganization(c.env.DB, c.get("access"))),
  )
  .openapi(
    createRoute({ method: "put", path: "/organizations/{orgId}", summary: "Change name, timezone, type and tools", middleware: requireMember, request: { params, ...jsonBody(contracts.updateOrganizationSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const access = await authorize(c, "organization.update", {});
      await service.updateOrganization(c.env.DB, auditContext(c), access, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  );
