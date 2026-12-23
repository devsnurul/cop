import { z } from "zod";
import { dateSchema, reasonSchema } from "./accounting";
import { amountSchema } from "./money";

const id = z.string().min(1).max(64);
const name = z.string().trim().min(2, "Enter at least 2 characters.").max(100);
const reason = reasonSchema.shape.reason;
/** Units are kept in millionths. "12.5" becomes "12500000". */
export function parseUnits(text: string): string | null {
  const match = /^(\d{1,10})(?:\.(\d{1,6}))?$/.exec(text.replaceAll(",", "").trim());
  return match ? BigInt((match[1] ?? "") + (match[2] ?? "").padEnd(6, "0")).toString() : null;
}
export function formatUnits(millionths: string): string {
  const value = BigInt(millionths);
  const digits = (value < 0n ? -value : value).toString().padStart(7, "0");
  const fraction = digits.slice(-6).replace(/0+$/, "");
  return `${value < 0n ? "-" : ""}${new Intl.NumberFormat("en-IN").format(BigInt(digits.slice(0, -6)))}${fraction && `.${fraction}`}`;
}
const units = z.string().regex(/^[1-9]\d{0,15}$/, { error: "Enter a number of units above zero.", abort: true });

export const PAYMENT_METHODS = ["bank_transfer", "cheque", "cash", "other"] as const;
const payment = { method: z.enum(PAYMENT_METHODS), reference: z.string().trim().min(2, "Enter the bank or receipt reference.").max(100) };

export const fundInputSchema = z.object({ name, ownershipMode: z.enum(["dynamic", "fixed"]) });
export const investmentInputSchema = z.object({
  name,
  category: name,
  /** Null makes an individual investment, with its own participants. */
  poolId: id.nullable().default(null),
  ownershipMode: z.enum(["dynamic", "fixed"]).default("dynamic"),
  managerMembershipId: id.nullable().default(null),
  startDate: dateSchema,
  expectedEndDate: dateSchema.nullable().default(null),
});

export const unitChangeSchema = z
  .object({ poolId: id, kind: z.enum(["issue", "transfer", "cancel"]), shareholderId: id, toShareholderId: id.nullable().default(null), units, reason })
  .refine((c) => (c.kind === "transfer") === (c.toShareholderId !== null) && c.toShareholderId !== c.shareholderId, { path: ["toShareholderId"], message: "Choose who receives the units, for a transfer only." });
export const capitalCallSchema = z
  .object({ poolId: id, dueDate: dateSchema, reason, lines: z.array(z.object({ shareholderId: id, amount: amountSchema })).min(1).max(200) })
  .refine((c) => new Set(c.lines.map((l) => l.shareholderId)).size === c.lines.length, { path: ["lines"], message: "List each shareholder once." });
export const commitmentCancelSchema = z.object({ commitmentId: id, reason });
export const contributionInputSchema = z.object({
  poolId: id, shareholderId: id, commitmentId: id.nullable().default(null), amount: amountSchema, receivedOn: dateSchema, ...payment, documentId: id.nullable().default(null),
});
export const unitIssueSchema = z.object({ contributionId: id });
export const withdrawalInputSchema = z.object({ poolId: id, shareholderId: id, units, reason });
export const capitalReturnSchema = z.object({ poolId: id, amount: amountSchema, reason });
export const payoutInputSchema = z.object({ payoutId: id, paidOn: dateSchema, ...payment });

const movement = { investmentId: id, amount: amountSchema, date: dateSchema, description: z.string().trim().min(3, "Describe this.").max(500) };
export const investmentMoneySchema = z.object(movement);
export const investmentSaleSchema = z.object({ ...movement, /** The part of the cost that was sold. Null means all of it. */ costSold: amountSchema.nullable().default(null) });
/** A value of zero is allowed: an investment can fail. */
export const valuationInputSchema = z.object({
  investmentId: id, value: z.string().regex(/^(0|[1-9]\d{0,14})$/, "Enter an amount."), valuedOn: dateSchema, method: z.string().trim().min(3, "Say how it was valued.").max(300),
});
export const expenseInputSchema = z.object({ poolId: id, investmentId: id.nullable().default(null), amount: amountSchema, date: dateSchema, description: movement.description });
export const valuationLimitSchema = z.object({ days: z.number().int().min(1).max(366) });

export const distributionInputSchema = z
  .object({
    targetType: z.enum(["pool", "share_class"]), targetId: id, declared: amountSchema, payOn: dateSchema, reason,
    /** In hundredths of a percent. 1000 is 10%. */
    withholdingBp: z.number().int().min(0).max(5000).default(0),
    /** Null splits by units or shares. Amounts given here replace that, and must add up exactly. */
    manualLines: z.array(z.object({ shareholderId: id, amount: amountSchema })).min(1).max(1000).nullable().default(null),
  })
  .refine((d) => !d.manualLines || new Set(d.manualLines.map((l) => l.shareholderId)).size === d.manualLines.length, { path: ["manualLines"], message: "List each shareholder once." })
  .refine((d) => !d.manualLines || d.manualLines.reduce((sum, l) => sum + BigInt(l.amount), 0n) === BigInt(d.declared), { path: ["manualLines"], message: "The amounts must add up to the declared total." });

const money = z.string();
export const fundSchema = z.object({
  id: z.string(), name: z.string(), kind: z.enum(["fund", "direct"]), ownershipMode: z.enum(["fixed", "dynamic"]),
  netAssets: money, cash: money, capital: money, paperGain: money, paperChange: money, realizedProfit: money, distributable: money, totalUnits: money,
  /** Null when units can be issued and redeemed now. */
  blocked: z.string().nullable(),
});
export type Fund = z.infer<typeof fundSchema>;
export const investmentSchema = z.object({
  id: z.string(), poolId: z.string(), poolName: z.string(), poolKind: z.enum(["fund", "direct"]), name: z.string(), category: z.string(), manager: z.string().nullable(),
  startDate: z.string(), expectedEndDate: z.string().nullable(), cost: money, value: money, paperChange: money, invested: money, realized: money,
  lastValued: z.string().nullable(), status: z.enum(["planned", "active", "exited"]),
});
export type Investment = z.infer<typeof investmentSchema>;
export const fundDetailsSchema = fundSchema.extend({
  holders: z.array(z.object({ shareholderId: z.string(), legalName: z.string(), units: z.string(), capital: money, committed: money, paid: money, outstanding: money })),
  investments: z.array(investmentSchema),
});
export const commitmentSchema = z.object({
  id: z.string(), poolId: z.string(), poolName: z.string(), shareholderId: z.string(), legalName: z.string(), amount: money, paid: money, outstanding: money, dueDate: z.string(), cancelled: z.boolean(),
});
export type Commitment = z.infer<typeof commitmentSchema>;
export const contributionSchema = z.object({
  id: z.string(), poolId: z.string(), poolName: z.string(), shareholderId: z.string(), legalName: z.string(), amount: money, receivedOn: z.string(),
  method: z.enum(PAYMENT_METHODS), reference: z.string(), units: z.string().nullable(), awaitingUnits: z.boolean(),
});
export const payoutSchema = z.object({
  id: z.string(), kind: z.enum(["withdrawal", "capital_return", "distribution"]), poolName: z.string().nullable(), shareholderId: z.string(), legalName: z.string(),
  amount: money, dueOn: z.string(), paidOn: z.string().nullable(), reference: z.string().nullable(),
});
export const distributionSchema = z.object({
  id: z.string(), targetName: z.string(), declared: money, recordDate: z.string(), payOn: z.string(), status: z.enum(["draft", "pending", "approved", "rejected", "cancelled"]),
  lines: z.array(z.object({ shareholderId: z.string(), legalName: z.string(), quantity: z.string(), gross: money, withholding: money, net: money })),
});
export const distributionLimitsSchema = z.array(z.object({ targetType: z.enum(["pool", "share_class"]), targetId: z.string(), name: z.string(), distributable: money }));

export const statementLineSchema = z.object({
  accountId: z.string(), postedOn: dateSchema, amount: z.string().regex(/^-?[1-9]\d{0,14}$/, "Enter an amount."), description: z.string().trim().max(300),
});
export const statementImportSchema = z.object({ lines: z.array(statementLineSchema).min(1).max(500) });
export const matchSchema = z.object({ statementLineId: id, entryId: id, lineNo: z.number().int().min(1) });
export const reconciliationSchema = z.object({
  statement: z.array(statementLineSchema.extend({ id: z.string(), entryNo: z.number().nullable() })),
  ledger: z.array(z.object({ entryId: z.string(), lineNo: z.number(), entryNo: z.number(), date: z.string(), description: z.string(), amount: money })),
  statementBalance: money, ledgerBalance: money,
});
