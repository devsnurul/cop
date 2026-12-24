import type * as contracts from "@cop/contracts";
import type { Operation } from "@cop/contracts";
import type { z } from "zod";
import type { AuditContext } from "../../platform/audit";
import { today } from "../../platform/dates";
import { AppError, REFERENCE_WAITING } from "../../platform/errors";
import { prepareRequest } from "../approvals/service";
import type { Access } from "../authorization/access";
import { findInvestment } from "../investments/service";
import { findShareholder } from "../shareholders/service";
import { findAwaiting, findCommitment, findPayout, mustFitCommitment } from "./operations";
import { readPool, redemption } from "./pool";

type In<K extends keyof typeof contracts> = (typeof contracts)[K] extends z.ZodType ? z.output<(typeof contracts)[K]> : never;
export const notFuture = (access: Access, date: string) => {
  if (date > today(access.timezone)) throw new AppError(422, "FUTURE_DATE", "The date can't be in the future.");
};
/** The same payment, sent once more before anyone decided the first. Without this, uploading a file twice would ask for everything twice. */
export async function mustNotWait(db: D1Database, orgId: string, operations: Operation[], { method, reference }: { method: string; reference: string }) {
  const waiting = await db
    .prepare(
      `SELECT 1 FROM approval_requests WHERE org_id = ? AND status = 'pending' AND operation IN (SELECT value FROM json_each(?))
         AND payload_json ->> 'method' = ? AND lower(payload_json ->> 'reference') = lower(?)`,
    )
    .bind(orgId, JSON.stringify(operations), method, reference)
    .first();
  if (waiting) throw new AppError(409, "ALREADY_WAITING", REFERENCE_WAITING);
}
export const send = async (db: D1Database, ctx: AuditContext, access: Access, operation: Operation, payload: object, amount?: bigint, subjectIds: (string | null)[] = []) => {
  const { id, statements } = await prepareRequest(db, ctx, {
    orgId: access.orgId, operation, payload, createdBy: access.userId, subjectIds: subjectIds.filter((s) => s !== null), ...(amount === undefined ? {} : { amount }),
  });
  return { statements, result: { id } };
};
const active = async (db: D1Database, orgId: string, id: string) => {
  const found = await findShareholder(db, orgId, id);
  if (found.status !== "active") throw new AppError(409, "NOT_ACTIVE", "This shareholder is not approved yet.");
  return found;
};

export async function askUnitChange(db: D1Database, ctx: AuditContext, access: Access, input: In<"unitChangeSchema">) {
  const { pool } = await readPool(db, access.orgId, input.poolId, today(access.timezone));
  if (pool.ownershipMode === "dynamic" && input.kind !== "transfer") {
    throw new AppError(422, "DYNAMIC_FUND", "In this fund, units come from contributions and withdrawals. Here you can only transfer them.");
  }
  const from = await active(db, access.orgId, input.shareholderId);
  const to = input.toShareholderId ? await active(db, access.orgId, input.toShareholderId) : null;
  return send(db, ctx, access, "unit_change", { ...input, fund: pool.name, shareholder: from.legal_name, toShareholder: to?.legal_name ?? null }, undefined, [from.user_id, to?.user_id ?? null]);
}

export async function askCapitalCall(db: D1Database, ctx: AuditContext, access: Access, input: In<"capitalCallSchema">) {
  const { pool } = await readPool(db, access.orgId, input.poolId, today(access.timezone));
  const people = await Promise.all(input.lines.map((l) => active(db, access.orgId, l.shareholderId)));
  const lines = input.lines.map((l, i) => ({ ...l, shareholder: people[i]?.legal_name }));
  // Everyone in a call owes money by it, so it is nobody's private benefit. A single commitment is about one person.
  return send(db, ctx, access, "capital_call", { ...input, lines, fund: pool.name }, input.lines.reduce((sum, l) => sum + BigInt(l.amount), 0n), people.length === 1 ? [people[0]?.user_id ?? null] : []);
}
export async function askCommitmentCancel(db: D1Database, ctx: AuditContext, access: Access, input: In<"commitmentCancelSchema">) {
  const c = await findCommitment(db, access.orgId, input.commitmentId);
  if (c.cancelled_at !== null) throw new AppError(409, "ALREADY_CANCELLED", "This commitment was already cancelled.");
  const [{ pool }, who] = await Promise.all([readPool(db, access.orgId, c.pool_id, today(access.timezone)), findShareholder(db, access.orgId, c.shareholder_id)]);
  return send(db, ctx, access, "commitment_cancel", { ...input, poolId: c.pool_id, fund: pool.name, shareholder: who.legal_name, outstanding: c.outstanding }, BigInt(c.outstanding), [who.user_id]);
}

export async function askContribution(db: D1Database, ctx: AuditContext, access: Access, input: In<"contributionInputSchema">) {
  notFuture(access, input.receivedOn);
  const [{ pool }, who] = await Promise.all([readPool(db, access.orgId, input.poolId, today(access.timezone)), active(db, access.orgId, input.shareholderId)]);
  await mustFitCommitment(db, access.orgId, input);
  if (await db.prepare("SELECT 1 FROM contributions WHERE org_id = ? AND method = ? AND lower(reference) = lower(?)").bind(access.orgId, input.method, input.reference).first()) {
    throw new AppError(409, "ALREADY_RECORDED", "This payment reference was already recorded.");
  }
  await mustNotWait(db, access.orgId, ["contribution"], input);
  if (input.documentId) {
    // Evidence must be this shareholder's, so nobody can point at another person's document.
    const found = await db.prepare("SELECT 1 FROM documents WHERE org_id = ? AND id = ? AND shareholder_id = ?").bind(access.orgId, input.documentId, input.shareholderId).first();
    if (!found) throw new AppError(422, "UNKNOWN_DOCUMENT", "Choose a document of this shareholder.");
  }
  return send(db, ctx, access, "contribution", { ...input, fund: pool.name, shareholder: who.legal_name }, BigInt(input.amount), [who.user_id]);
}
export async function askUnitIssue(db: D1Database, ctx: AuditContext, access: Access, input: In<"unitIssueSchema">) {
  const c = await findAwaiting(db, access.orgId, input.contributionId);
  const [state, who] = await Promise.all([readPool(db, access.orgId, c.pool_id, today(access.timezone)), findShareholder(db, access.orgId, c.shareholder_id)]);
  if (state.blocked) throw new AppError(409, "BLOCKED", state.blocked);
  return send(db, ctx, access, "unit_issue", { ...input, poolId: c.pool_id, amount: String(c.amount), fund: state.pool.name, shareholder: who.legal_name }, BigInt(c.amount), [who.user_id]);
}

export async function askWithdrawal(db: D1Database, ctx: AuditContext, access: Access, input: In<"withdrawalInputSchema">) {
  const [state, who] = await Promise.all([readPool(db, access.orgId, input.poolId, today(access.timezone)), active(db, access.orgId, input.shareholderId)]);
  if (state.blocked) throw new AppError(409, "BLOCKED", state.blocked);
  const { payment } = redemption(state, input.shareholderId, BigInt(input.units));
  // The price is worked out again at approval. This one is shown as an estimate and picks the approval rule.
  return send(db, ctx, access, "withdrawal", { ...input, fund: state.pool.name, shareholder: who.legal_name, estimate: payment.toString() }, payment, [who.user_id]);
}
export async function askCapitalReturn(db: D1Database, ctx: AuditContext, access: Access, input: In<"capitalReturnSchema">) {
  const { pool } = await readPool(db, access.orgId, input.poolId, today(access.timezone));
  return send(db, ctx, access, "capital_return", { ...input, fund: pool.name }, BigInt(input.amount));
}
export async function askPayout(db: D1Database, ctx: AuditContext, access: Access, input: In<"payoutInputSchema">) {
  notFuture(access, input.paidOn);
  const p = await findPayout(db, access.orgId, input.payoutId);
  if (p.paid_on) throw new AppError(409, "ALREADY_PAID", "This was already paid.");
  const who = await findShareholder(db, access.orgId, p.shareholder_id);
  return send(db, ctx, access, "payout", { ...input, poolId: p.pool_id, amount: String(p.amount), shareholder: who.legal_name }, BigInt(p.amount), [p.user_id]);
}

type InvestmentKeys = "investment_funding" | "investment_income" | "investment_sale" | "investment_valuation";
export async function askInvestment(db: D1Database, ctx: AuditContext, access: Access, operation: InvestmentKeys, input: { investmentId: string; amount?: string; value?: string; date?: string; valuedOn?: string }) {
  notFuture(access, input.date ?? input.valuedOn ?? "");
  const investment = await findInvestment(db, access.orgId, input.investmentId);
  return send(db, ctx, access, operation, { ...input, poolId: investment.pool_id, investment: investment.name }, BigInt(input.amount ?? input.value ?? "0"));
}
export async function askExpense(db: D1Database, ctx: AuditContext, access: Access, input: In<"expenseInputSchema">) {
  notFuture(access, input.date);
  const { pool } = await readPool(db, access.orgId, input.poolId, today(access.timezone));
  const investment = input.investmentId ? await findInvestment(db, access.orgId, input.investmentId) : null;
  if (investment && investment.pool_id !== input.poolId) throw new AppError(422, "WRONG_FUND", "This investment belongs to another fund.");
  return send(db, ctx, access, "expense", { ...input, fund: pool.name, investment: investment?.name ?? null }, BigInt(input.amount));
}
