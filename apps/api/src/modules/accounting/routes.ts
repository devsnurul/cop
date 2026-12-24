import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { IDEMPOTENCY_HEADER, once } from "../../platform/idempotency";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, requireMember, requireMemberRecentCheck } from "../authorization/access";
import { askOpening } from "./opening";
import * as service from "./service";

const base = "/organizations/{orgId}/accounting" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const done = { done: true as const };
const { createdSchema, doneSchema } = contracts;

const read = <const P extends string, Q extends z.ZodObject, R extends z.ZodType>(path: P, summary: string, query: Q, data: R) =>
  createRoute({ method: "get", path, summary, middleware: requireMember, request: { params: org, query }, responses: responds(data) });
const write = <const P extends string, Q extends z.ZodObject, B extends z.ZodType, R extends z.ZodType>(path: P, summary: string, params: Q, body: B, data: R) =>
  createRoute({ method: "post", path, summary, middleware: requireMemberRecentCheck, request: { params, ...jsonBody(body) }, responses: responds(data) });
/** The same, for a command that `once` protects. */
const command = <const P extends string, Q extends z.ZodObject, B extends z.ZodType>(path: P, summary: string, params: Q, body: B) =>
  createRoute({ method: "post", path, summary, middleware: requireMemberRecentCheck, parameters: [IDEMPOTENCY_HEADER], request: { params, ...jsonBody(body) }, responses: responds(createdSchema) });
const none = z.object({});

const setup = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(write(`${base}/setup`, "Create the accounts and first period", org, contracts.periodInputSchema, doneSchema), async (c) => {
    const access = await authorize(c, "period.close", {});
    await service.setUp(c.env.DB, auditContext(c), access, c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(read(`${base}/accounts`, "Chart of accounts", none, z.array(contracts.accountSchema)), async (c) => {
    const { orgId } = await authorize(c, "journal_entry.read", {});
    return reply(c, await service.listAccounts(c.env.DB, orgId));
  })
  .openapi(write(`${base}/accounts`, "Add an account", org, contracts.accountInputSchema, createdSchema), async (c) => {
    const access = await authorize(c, "journal_entry.create", {});
    return reply(c, await service.addAccount(c.env.DB, auditContext(c), access, c.req.valid("json")));
  })
  .openapi(read(`${base}/periods`, "Periods", none, z.array(contracts.periodSchema)), async (c) => {
    const { orgId } = await authorize(c, "journal_entry.read", {});
    return reply(c, await service.listPeriods(c.env.DB, orgId));
  })
  .openapi(write(`${base}/periods`, "Open a new period", org, contracts.periodInputSchema, doneSchema), async (c) => {
    const access = await authorize(c, "period.close", {});
    await service.addPeriod(c.env.DB, auditContext(c), access, c.req.valid("json"));
    return reply(c, done);
  })
  .openapi(
    createRoute({ method: "post", path: `${base}/periods/{id}/close`, summary: "Close a period", middleware: requireMemberRecentCheck, request: { params: one }, responses: responds(doneSchema) }),
    async (c) => {
      const { id: periodId } = c.req.valid("param");
      const access = await authorize(c, "period.close", { resourceId: periodId });
      await service.closePeriod(c.env.DB, auditContext(c), access, periodId);
      return reply(c, done);
    },
  )
  .openapi(command(`${base}/periods/{id}/reopen`, "Ask to reopen a period", one, contracts.reasonSchema), async (c) => {
    const { id: periodId } = c.req.valid("param");
    const access = await authorize(c, "period.close", { resourceId: periodId });
    const input = c.req.valid("json");
    return reply(c, await once(c, input, async () => {
      const request = await service.askReopen(c.env.DB, auditContext(c), access, periodId, input.reason);
      return { statements: request.statements, result: { id: request.id } };
    }));
  });

const journal = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    read(`${base}/entries`, "Posted entries, newest first", z.object({ before: z.coerce.number().int().min(1).optional(), accountId: id.optional() }), z.array(contracts.entrySchema)),
    async (c) => {
      const { orgId } = await authorize(c, "journal_entry.read", {});
      return reply(c, await service.listEntries(c.env.DB, orgId, c.req.valid("query")));
    },
  )
  .openapi(command(`${base}/entries`, "Ask to post an entry", org, contracts.entryInputSchema), async (c) => {
    const access = await authorize(c, "journal_entry.create", {});
    const input = c.req.valid("json");
    return reply(c, await once(c, input, async () => {
      const request = await service.askEntry(c.env.DB, auditContext(c), access, input);
      return { statements: request.statements, result: { id: request.id } };
    }));
  })
  .openapi(command(`${base}/opening-balances`, "Ask to bring in the balances of old books", org, contracts.openingInputSchema), async (c) => {
    const input = c.req.valid("json");
    const access = await authorize(c, "journal_entry.create", { poolId: input.poolId });
    return reply(c, await once(c, input, async () => {
      const request = await askOpening(c.env.DB, auditContext(c), access, input);
      return { statements: request.statements, result: { id: request.id } };
    }));
  })
  .openapi(command(`${base}/entries/{id}/reverse`, "Ask to reverse an entry", one, contracts.reversalInputSchema), async (c) => {
    const { id: entryId } = c.req.valid("param");
    const access = await authorize(c, "journal_entry.create", { resourceId: entryId });
    const input = c.req.valid("json");
    return reply(c, await once(c, input, async () => {
      const request = await service.askReversal(c.env.DB, auditContext(c), access, entryId, input);
      return { statements: request.statements, result: { id: request.id } };
    }));
  })
  .openapi(read(`${base}/trial-balance`, "Trial balance on a date", z.object({ date: contracts.dateSchema, poolId: id.optional() }), contracts.trialBalanceSchema), async (c) => {
    const { orgId } = await authorize(c, "journal_entry.read", {});
    const { date, poolId } = c.req.valid("query");
    return reply(c, await service.trialBalance(c.env.DB, orgId, date, poolId));
  });

export const accounting = new OpenAPIHono<AppEnv>().route("/", setup).route("/", journal);
