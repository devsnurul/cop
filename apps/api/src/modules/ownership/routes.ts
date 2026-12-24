import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { IDEMPOTENCY_HEADER, once } from "../../platform/idempotency";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember, requireMemberRecentCheck } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/ownership" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const ownership = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: `${base}/classes`, summary: "Share classes", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.shareClassSchema)) }),
    async (c) => {
      const { orgId } = await mustHold(c, "ownership.read");
      return reply(c, await service.listClasses(c.env.DB, orgId));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/classes`, summary: "Create a share class", middleware: requireMemberRecentCheck, request: { params: org, ...jsonBody(contracts.shareClassInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const access = await authorize(c, "ownership.create", {});
      return reply(c, await service.addClass(c.env.DB, auditContext(c), access, c.req.valid("json")));
    },
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/classes/{id}/holdings`, summary: "Who held what on a date", middleware: requireMember, request: { params: one, query: z.object({ date: contracts.dateSchema }) }, responses: responds(contracts.holdingsSchema) }),
    async (c) => {
      const access = await mustHold(c, "ownership.read");
      return reply(c, await service.holdings(c.env.DB, access, c.req.valid("param").id, c.req.valid("query").date));
    },
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/classes/{id}/history`, summary: "Every change", middleware: requireMember, request: { params: one }, responses: responds(contracts.shareHistorySchema) }),
    async (c) => {
      const access = await mustHold(c, "ownership.read");
      return reply(c, await service.history(c.env.DB, access, c.req.valid("param").id));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/changes`, summary: "Ask to issue, transfer or cancel shares", middleware: requireMemberRecentCheck, parameters: [IDEMPOTENCY_HEADER], request: { params: org, ...jsonBody(contracts.shareChangeSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => {
      const access = await authorize(c, "ownership.create", {});
      const input = c.req.valid("json");
      return reply(c, await once(c, input, async () => {
        const request = await service.askChange(c.env.DB, auditContext(c), access, input);
        return { statements: request.statements, result: { id: request.id } };
      }));
    },
  );
