import { z } from "zod";

/** What can need approval. Phase 5 adds money movements. */
export const OPERATIONS = ["approval_policy", "organization_security", "membership_application", "shareholder_registration", "journal_entry", "journal_reversal", "period_reopen", "share_change",
  "unit_change", "capital_call", "commitment_cancel", "contribution", "unit_issue", "withdrawal", "capital_return", "payout",
  "investment_funding", "investment_income", "investment_sale", "investment_valuation", "expense", "distribution", "valuation_limit",
  "due_payment", "due_waiver", "club_money", "club_money_reversal", "opening_balance",
] as const;
export const operationSchema = z.enum(OPERATIONS);
export type Operation = z.infer<typeof operationSchema>;

const amount = z.string().regex(/^\d{1,18}$/, { error: "Enter a whole number of poisha.", abort: true });
export const approvalStepSchema = z.object({
  /** Null means anyone who has the operation's approve permission. A role narrows that further. */
  roleId: z.string().max(64).nullable(),
  requiredCount: z.number().int().min(1).max(10),
  deadlineHours: z.number().int().min(1).max(720).nullable().default(null),
});
export type ApprovalStep = z.infer<typeof approvalStepSchema>;
/** Tiers in rising order. The last has no limit, so every amount has a rule. */
export const tiersSchema = z
  .array(z.object({ upTo: amount.nullable(), steps: z.array(approvalStepSchema).min(1).max(5) }))
  .min(1)
  .max(10)
  .refine(
    (tiers) =>
      tiers.every((tier, i) => {
        const before = tiers[i - 1]?.upTo;
        return (tier.upTo === null) === (i === tiers.length - 1) && (i === 0 || tier.upTo === null || BigInt(tier.upTo) > BigInt(before ?? "0"));
      }),
    "List amounts from low to high, and leave the last one without a limit.",
  );
export type Tiers = z.infer<typeof tiersSchema>;

export const policyChangeSchema = z.object({ operation: operationSchema, tiers: tiersSchema });
export const securityChangeSchema = z.object({ requireMfa: z.boolean() });
export const policyListSchema = z.array(z.object({ operation: operationSchema, version: z.number().int(), tiers: tiersSchema }));

export const decisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reason: z.string().trim().max(500).default(""),
    /** Set when deciding for someone who delegated to you. */
    onBehalfOf: z.string().max(64).nullable().default(null),
  })
  .refine((d) => d.decision === "approve" || d.reason.length >= 3, { path: ["reason"], message: "Give a reason for rejecting." });
export const delegationInputSchema = z
  .object({ toMembershipId: z.string().max(64), operation: operationSchema.nullable().default(null), startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })
  .refine((d) => Date.parse(d.endsAt) > Math.max(Date.now(), Date.parse(d.startsAt)), { path: ["endsAt"], message: "The end must be in the future and after the start." })
  .refine((d) => Date.parse(d.endsAt) - Date.parse(d.startsAt) <= 90 * 86_400_000, { path: ["endsAt"], message: "Delegate for at most 90 days." });

export const delegationSchema = z.object({
  id: z.string(), fromMembershipId: z.string(), fromName: z.string(), toName: z.string(), operation: operationSchema.nullable(),
  startsAt: z.iso.datetime(), endsAt: z.iso.datetime(),
});
export type Delegation = z.infer<typeof delegationSchema>;

export const approvalRequestSchema = z.object({
  id: z.string(),
  operation: operationSchema,
  status: z.enum(["pending", "approved", "rejected", "cancelled"]),
  amount: z.string().nullable(),
  payload: z.record(z.string(), z.unknown()),
  createdBy: z.string(),
  createdByName: z.string(),
  createdAt: z.iso.datetime(),
  currentStep: z.number().int(),
  steps: z.array(approvalStepSchema),
  overdue: z.boolean(),
  decisions: z.array(z.object({ step: z.number().int(), actorName: z.string(), authorityName: z.string(), decision: z.enum(["approve", "reject"]), reason: z.string(), at: z.iso.datetime() })),
});
export type ApprovalRequest = z.infer<typeof approvalRequestSchema>;
export const approvalListSchema = z.array(approvalRequestSchema);
export const decisionResultSchema = z.object({ status: approvalRequestSchema.shape.status });
