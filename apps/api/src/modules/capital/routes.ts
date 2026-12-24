import * as contracts from "@cop/contracts";
import type { Permission } from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context } from "hono";
import type { AppEnv } from "../../app";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { IDEMPOTENCY_HEADER, once } from "../../platform/idempotency";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import * as bank from "../accounting/reconciliation";
import { prepareRequest } from "../approvals/service";
import { auditContext } from "../authentication/session";
import { authorize, mustHold, requireMember, requireMemberRecentCheck, type Access } from "../authorization/access";
import { decide, type Target } from "../authorization/decide";
import { askDistribution, listDistributions, listLimits } from "../distributions/service";
import { addInvestment, findInvestment, insertPool, listInvestments } from "../investments/service";
import { findShareholder } from "../shareholders/service";
import { findCommitment, findPayout } from "./operations";
import * as reads from "./reads";
import * as ask from "./requests";

const base = "/organizations/{orgId}" as const;
const id = z.string().max(64);
const org = z.object({ orgId: id });
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);
type Reply = { statements: D1PreparedStatement[]; result: { id: string } };
type Scope = { db: D1Database; ctx: AuditContext; access: Access };

/** One financial command: check input, find what it is about, check permission on that, then act once per Idempotency-Key. */
function command<const P extends string, B extends z.ZodType<object>>(
  app: OpenAPIHono<AppEnv>, path: P, summary: string, permission: Permission, body: B,
  about: (db: D1Database, orgId: string, input: z.output<B>) => Target | Promise<Target>,
  run: (env: Scope, input: z.output<B>) => Promise<Reply>,
) {
  const route = createRoute({ method: "post", path: `${base}${path}`, summary, middleware: requireMemberRecentCheck, parameters: [IDEMPOTENCY_HEADER], request: { params: org, ...jsonBody(body) }, responses: responds(contracts.createdSchema) });
  app.openapi(route, (async (c: Context<AppEnv>) => {
    const input = c.req.valid("json" as never) as z.output<B>;
    const { orgId } = c.get("access");
    const access = await authorize(c, permission, await about(c.env.DB, orgId, input));
    return reply(c, await once(c, input, () => run({ db: c.env.DB, ctx: auditContext(c), access }, input)));
  }) as never);
}
function list<const P extends string, R extends z.ZodType>(app: OpenAPIHono<AppEnv>, path: P, summary: string, permission: Permission, data: R, run: (db: D1Database, access: Access) => Promise<z.output<R>>) {
  const route = createRoute({ method: "get", path: `${base}${path}`, summary, middleware: requireMember, request: { params: org }, responses: responds(data) });
  app.openapi(route, (async (c: Context<AppEnv>) => reply(c, await run(c.env.DB, await mustHold(c, permission)))) as never);
}

const inPool = (_: D1Database, __: string, i: { poolId: string; amount?: string; investmentId?: string | null }): Target => ({ poolId: i.poolId, investmentId: i.investmentId ?? null, amount: i.amount ? BigInt(i.amount) : null });
const ofHolder = async (db: D1Database, orgId: string, i: { poolId: string; shareholderId: string; amount?: string }): Promise<Target> => ({ ...inPool(db, orgId, i), ownerId: (await findShareholder(db, orgId, i.shareholderId)).user_id });
const ofInvestment = async (db: D1Database, orgId: string, i: { investmentId: string; amount?: string }): Promise<Target> => ({
  poolId: (await findInvestment(db, orgId, i.investmentId)).pool_id, investmentId: i.investmentId, amount: i.amount ? BigInt(i.amount) : null,
});

const app = new OpenAPIHono<AppEnv>({ defaultHook });

list(app, "/funds", "Funds and individual investments, with their value", "fund.read", z.array(contracts.fundSchema), reads.listFunds);
app.openapi(
  createRoute({ method: "get", path: `${base}/funds/{id}`, summary: "One fund, its holders and investments", middleware: requireMember, request: { params: org.extend({ id }) }, responses: responds(contracts.fundDetailsSchema) }),
  async (c) => {
    const { id: poolId } = c.req.valid("param");
    const access = await mustHold(c, "fund.read");
    const visible = (await reads.visibleFunds(c.env.DB, access)).includes(poolId);
    // Not visible looks the same as not existing.
    if (!visible) await authorize(c, "fund.read", { poolId, resourceId: poolId, ownerId: null });
    return reply(c, await reads.fundDetails(c.env.DB, access, poolId));
  },
);
command(app, "/funds", "Create a fund", "fund.create", contracts.fundInputSchema, () => ({}), ({ db, ctx, access }, input) => {
  const poolId = crypto.randomUUID();
  return Promise.resolve({
    result: { id: poolId },
    statements: [insertPool(db, access.orgId, poolId, input.name, "fund", input.ownershipMode), auditInsert(db, ctx, { action: "fund.created", actorId: access.userId, orgId: access.orgId, resourceType: "fund", resourceId: poolId, metadata: input })],
  });
});
command(app, "/funds/unit-changes", "Ask to issue, transfer or cancel units", "fund.update", contracts.unitChangeSchema, inPool, (e, i) => ask.askUnitChange(e.db, e.ctx, e.access, i));
command(app, "/capital-calls", "Ask shareholders to commit money", "fund.update", contracts.capitalCallSchema, inPool, (e, i) => ask.askCapitalCall(e.db, e.ctx, e.access, i));
command(app, "/commitments/cancel", "Ask to cancel what is still owed", "fund.update", contracts.commitmentCancelSchema,
  async (db, orgId, i) => ({ poolId: (await findCommitment(db, orgId, i.commitmentId)).pool_id }), (e, i) => ask.askCommitmentCancel(e.db, e.ctx, e.access, i));
command(app, "/capital-returns", "Ask to return capital to all holders", "fund.update", contracts.capitalReturnSchema, inPool, (e, i) => ask.askCapitalReturn(e.db, e.ctx, e.access, i));
list(app, "/commitments", "What people agreed to pay, and what is outstanding", "contribution.read", z.array(contracts.commitmentSchema), (db, access) => reads.listCommitments(db, access));

list(app, "/contributions", "Verified contributions", "contribution.read", z.array(contracts.contributionSchema), (db, access) => reads.listContributions(db, access));
command(app, "/contributions", "Report money that arrived", "contribution.create", contracts.contributionInputSchema, ofHolder, (e, i) => ask.askContribution(e.db, e.ctx, e.access, i));
command(app, "/contributions/issue-units", "Ask to issue units for money that was waiting", "contribution.create", contracts.unitIssueSchema, () => ({ ownerId: null }), (e, i) => ask.askUnitIssue(e.db, e.ctx, e.access, i));
command(app, "/withdrawals", "Ask to withdraw", "withdrawal.create", contracts.withdrawalInputSchema, ofHolder, (e, i) => ask.askWithdrawal(e.db, e.ctx, e.access, i));
list(app, "/payouts", "Money owed and paid to shareholders", "payment.read", z.array(contracts.payoutSchema), (db, access) => reads.listPayouts(db, access));
command(app, "/payouts/pay", "Report that a payout was paid", "payment.create", contracts.payoutInputSchema,
  // Paying out is the organization's action, so a shareholder's permission for their own records does not reach it.
  async (db, orgId, i) => { const p = await findPayout(db, orgId, i.payoutId); return { poolId: p.pool_id, amount: BigInt(p.amount), ownerId: null }; }, (e, i) => ask.askPayout(e.db, e.ctx, e.access, i));

list(app, "/investments", "Investments with cost, value and result", "investment.read", z.array(contracts.investmentSchema), async (db, access) =>
  (await listInvestments(db, access.orgId)).filter((i) => decide(access, "investment.read", { poolId: i.poolId, investmentId: i.id, resourceId: i.id }).allowed));
command(app, "/investments", "Create an investment", "investment.create", contracts.investmentInputSchema, (_db, _org, i) => ({ poolId: i.poolId, investmentId: null }), (e, i) => addInvestment(e.db, e.ctx, e.access, i));
command(app, "/investments/fund", "Ask to invest money", "investment.update", contracts.investmentMoneySchema, ofInvestment, (e, i) => ask.askInvestment(e.db, e.ctx, e.access, "investment_funding", i));
command(app, "/investments/income", "Ask to record income", "investment.update", contracts.investmentMoneySchema, ofInvestment, (e, i) => ask.askInvestment(e.db, e.ctx, e.access, "investment_income", i));
command(app, "/investments/sell", "Ask to record a sale", "investment.update", contracts.investmentSaleSchema, ofInvestment, (e, i) => ask.askInvestment(e.db, e.ctx, e.access, "investment_sale", i));
command(app, "/investments/value", "Ask to record a valuation", "investment.update", contracts.valuationInputSchema, ofInvestment, (e, i) => ask.askInvestment(e.db, e.ctx, e.access, "investment_valuation", i));
command(app, "/expenses", "Ask to record an expense", "expense.create", contracts.expenseInputSchema, inPool, (e, i) => ask.askExpense(e.db, e.ctx, e.access, i));

list(app, "/distributions", "Distributions and their lines", "distribution.read", z.array(contracts.distributionSchema), listDistributions);
list(app, "/distributions/limits", "Profit that can be shared now", "distribution.create", contracts.distributionLimitsSchema, listLimits);
command(app, "/distributions", "Ask to distribute profit", "distribution.create", contracts.distributionInputSchema,
  (_db, _org, i) => ({ poolId: i.targetType === "pool" ? i.targetId : null, amount: BigInt(i.declared) }), (e, i) => askDistribution(e.db, e.ctx, e.access, i));
command(app, "/approvals/valuation-limit", "Ask to change how old a valuation may be", "approval_policy.create", contracts.valuationLimitSchema, () => ({}), async (e, i) => {
  const request = await prepareRequest(e.db, e.ctx, { orgId: e.access.orgId, operation: "valuation_limit", payload: i, createdBy: e.access.userId });
  return { statements: request.statements, result: { id: request.id } };
});

const statements = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: `${base}/accounting/reconciliation/{id}`, summary: "Bank lines and ledger lines of one account", middleware: requireMember, request: { params: org.extend({ id }) }, responses: responds(contracts.reconciliationSchema) }),
    async (c) => {
      const { orgId } = await authorize(c, "payment.reconcile", {});
      return reply(c, await bank.overview(c.env.DB, orgId, c.req.valid("param").id));
    },
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/accounting/reconciliation/import`, summary: "Add bank statement lines", middleware: requireMember, request: { params: org, ...jsonBody(contracts.statementImportSchema) }, responses: responds(z.object({ added: z.number() })) }),
    async (c) => reply(c, await bank.importStatement(c.env.DB, auditContext(c), await authorize(c, "payment.reconcile", {}), c.req.valid("json"))),
  )
  .openapi(
    createRoute({ method: "post", path: `${base}/accounting/reconciliation/match`, summary: "Match a bank line to a ledger line", middleware: requireMember, request: { params: org, ...jsonBody(contracts.matchSchema) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await bank.match(c.env.DB, auditContext(c), await authorize(c, "payment.reconcile", {}), c.req.valid("json"));
      return reply(c, { done: true as const });
    },
  )
  .openapi(
    createRoute({ method: "delete", path: `${base}/accounting/reconciliation/match/{id}`, summary: "Undo a match", middleware: requireMember, request: { params: org.extend({ id }) }, responses: responds(contracts.doneSchema) }),
    async (c) => {
      await bank.unmatch(c.env.DB, auditContext(c), await authorize(c, "payment.reconcile", {}), c.req.valid("param").id);
      return reply(c, { done: true as const });
    },
  );

export const capital = new OpenAPIHono<AppEnv>().route("/", app).route("/", statements);
