import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember } from "../authorization/access";
import * as service from "./service";

const base = "/organizations/{orgId}/teams" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

export const teams = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: base, summary: "Teams with their results", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.teamSchema)) }),
    async (c) => reply(c, await service.listTeams(c.env.DB, await mustHold(c, "team.read"))),
  )
  .openapi(
    createRoute({ method: "post", path: base, summary: "Add a team", middleware: requireMember, request: { params: org, ...jsonBody(contracts.teamInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.createTeam(c.env.DB, auditContext(c), await authorize(c, "team.manage", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/{id}`, summary: "One team and its players", middleware: requireMember, request: { params: one }, responses: responds(contracts.teamDetailsSchema) }),
    async (c) => {
      const { orgId, id } = c.req.valid("param");
      await authorize(c, "team.read", { resourceId: id, ownerId: null });
      return reply(c, await service.getTeam(c.env.DB, orgId, id));
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}`, summary: "Change a team", middleware: requireMember, request: { params: one, ...jsonBody(contracts.teamInputSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      const access = await authorize(c, "team.manage", { resourceId: id, ownerId: null });
      await service.updateTeam(c.env.DB, auditContext(c), access, id, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/{id}/players`, summary: "Set the players of a team", middleware: requireMember, request: { params: one, ...jsonBody(contracts.playersSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      const { id } = c.req.valid("param");
      const access = await authorize(c, "team.manage", { resourceId: id, ownerId: null });
      await service.setPlayers(c.env.DB, auditContext(c), access, id, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  );
