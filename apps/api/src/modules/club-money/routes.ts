import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { AppError } from "../../platform/errors";
import { IDEMPOTENCY_HEADER, once } from "../../platform/idempotency";
import { jsonBody, responds, respondsPage } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember, requireMemberRecentCheck } from "../authorization/access";
import { findPerson } from "../people/service";
import { findDues, findMoney } from "./operations";
import * as ask from "./requests";
import * as service from "./service";

const base = "/organizations/{orgId}" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const one = org.extend({ id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
const replyPage = <T>(c: Context<AppEnv>, page: { items: T[]; nextCursor: string | null }) =>
  c.json({ data: page.items, meta: { requestId: c.get("requestId"), nextCursor: page.nextCursor } }, 200);

/** Asks for an approval. `once` makes a repeat harmless. */
const command = <const P extends string, Q extends z.ZodObject, B extends z.ZodType>(path: P, summary: string, params: Q, body: B) =>
  createRoute({ method: "post", path, summary, middleware: requireMemberRecentCheck, parameters: [IDEMPOTENCY_HEADER], request: { params, ...jsonBody(body) }, responses: responds(contracts.createdSchema) });

const fees = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: `${base}/fee-plans`, summary: "Fees that can be charged", middleware: requireMember, request: { params: org }, responses: responds(z.array(contracts.feePlanSchema)) }),
    async (c) => reply(c, await service.listPlans(c.env.DB, (await mustHold(c, "club_money.read")).orgId)),
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/fee-plans`, summary: "Add a fee", middleware: requireMember, request: { params: org, ...jsonBody(contracts.feePlanInputSchema) }, responses: responds(contracts.createdSchema) }),
    async (c) => reply(c, await service.addPlan(c.env.DB, auditContext(c), await authorize(c, "club_money.create", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "put", path: `${base}/fee-plans/{id}`, summary: "Change a fee for later charges", middleware: requireMember, request: { params: one, ...jsonBody(contracts.feePlanInputSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await service.updatePlan(c.env.DB, auditContext(c), await authorize(c, "club_money.create", {}), c.req.valid("param").id, c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/dues/charge`, summary: "Charge a fee to active people. Repeats are skipped", middleware: requireMemberRecentCheck, request: { params: org, ...jsonBody(contracts.chargeSchema) }, responses: responds(contracts.chargedSchema) }),
    async (c) => reply(c, await service.charge(c.env.DB, auditContext(c), await authorize(c, "club_money.create", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/dues`, summary: "Who owes what", middleware: requireMember, request: { params: org, query: contracts.dueQuerySchema }, responses: respondsPage(contracts.dueSchema) }),
    async (c) => replyPage(c, await service.listDues(c.env.DB, await mustHold(c, "club_money.read"), c.req.valid("query"))),
  )
  .openapi(command(`${base}/dues/payments`, "Report that a person paid fees", org, contracts.duePaymentSchema), async (c) => {
    const input = c.req.valid("json");
    const who = await findPerson(c.env.DB, c.get("access").orgId, input.personId);
    const access = await authorize(c, "club_money.create", { ownerId: who.user_id, amount: input.lines.reduce((sum, l) => sum + BigInt(l.amount), 0n) });
    return reply(c, await once(c, input, () => ask.askDuePayment(c.env.DB, auditContext(c), access, who, input)));
  })
  .openapi(command(`${base}/dues/{id}/waive`, "Ask to waive what is left of a fee", one, contracts.dueWaiveSchema), async (c) => {
    const input = c.req.valid("json");
    const [due] = await findDues(c.env.DB, c.get("access").orgId, [c.req.valid("param").id]);
    if (!due) throw new AppError(404, "NOT_FOUND", "Not found.");
    const access = await authorize(c, "club_money.create", { ownerId: due.user_id, amount: BigInt(due.outstanding) });
    return reply(c, await once(c, input, () => ask.askWaiver(c.env.DB, auditContext(c), access, due, input.reason)));
  });

const money = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: `${base}/club-money`, summary: "Everything received and spent, newest first", middleware: requireMember, request: { params: org, query: z.object({ cursor: z.string().max(200).optional() }) }, responses: respondsPage(contracts.clubMoneySchema) }),
    async (c) => replyPage(c, await service.listMoney(c.env.DB, (await authorize(c, "club_money.read", {})).orgId, c.req.valid("query").cursor)),
  )
  .openapi(
    createRoute({ method: "get", path: `${base}/club-money/summary`, summary: "This year's money, and what is unpaid", middleware: requireMember, request: { params: org }, responses: responds(contracts.clubSummarySchema) }),
    async (c) => reply(c, await service.summary(c.env.DB, await authorize(c, "club_money.read", {}))),
  )
  .openapi(command(`${base}/club-money`, "Report other money received or spent", org, contracts.clubMoneyInputSchema), async (c) => {
    const input = c.req.valid("json");
    const access = await authorize(c, "club_money.create", { ownerId: null, amount: BigInt(input.amount) });
    return reply(c, await once(c, input, () => ask.askMoney(c.env.DB, auditContext(c), access, input)));
  })
  .openapi(command(`${base}/club-money/{id}/reverse`, "Ask to reverse a record made by mistake", one, contracts.clubMoneyReverseSchema), async (c) => {
    const input = c.req.valid("json");
    const found = await findMoney(c.env.DB, c.get("access").orgId, c.req.valid("param").id);
    const access = await authorize(c, "club_money.create", { ownerId: null, amount: BigInt(found.amount) });
    return reply(c, await once(c, input, () => ask.askMoneyReversal(c.env.DB, auditContext(c), access, found, input)));
  });

export const clubMoney = new OpenAPIHono<AppEnv>().route("/", fees).route("/", money);
