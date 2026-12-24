import { z } from "zod";

/** Every permission in the platform. Later phases add theirs here. */
export const PERMISSIONS = [
  "organization.update",
  "member.read", "member.update",
  "application.read", "application.update", "application.approve",
  "shareholder.read", "shareholder.create", "shareholder.update", "shareholder.approve",
  "role.read", "role.manage",
  "document.read", "document.create", "document.verify",
  "identity_document.read", "identity_document.verify", "identity_document.export",
  "ownership.read", "ownership.create", "ownership.approve",
  "fund.read", "fund.create", "fund.update", "fund.approve",
  "investment.read", "investment.create", "investment.update", "investment.approve",
  "contribution.read", "contribution.create", "contribution.approve",
  "withdrawal.read", "withdrawal.create", "withdrawal.approve",
  "expense.read", "expense.create", "expense.approve",
  "payment.read", "payment.create", "payment.verify", "payment.reconcile",
  "payment_provider.manage",
  "journal_entry.read", "journal_entry.create", "journal_entry.approve",
  "period.close", "period.reopen",
  "distribution.read", "distribution.create", "distribution.approve",
  "approval_policy.read", "approval_policy.create", "approval_policy.approve",
  "person.read", "person.manage",
  "club_money.read", "club_money.create", "club_money.approve",
  "event.read", "event.manage",
  "team.read", "team.manage",
  "committee.read", "committee.manage",
  "report.read", "report.export",
  "audit_log.read", "audit_log.export",
] as const;
export const permissionSchema = z.enum(PERMISSIONS);
export type Permission = z.infer<typeof permissionSchema>;

const list = z.array(z.string().min(1).max(100)).min(1).max(50);
export const conditionsSchema = z.strictObject({
  /** Highest amount, in poisha. */
  maxAmount: z.string().regex(/^\d{1,18}$/).optional(),
  statuses: list.optional(),
  departments: list.optional(),
  ownOnly: z.literal(true).optional(),
  /** Whole hours in the organization's timezone, such as 9 to 17. */
  hours: z
    .strictObject({ from: z.number().int().min(0).max(23), to: z.number().int().min(1).max(24) })
    .refine((h) => h.from < h.to, "The start must be before the end.")
    .optional(),
});
export type Conditions = z.infer<typeof conditionsSchema>;

const effect = z.enum(["allow", "deny"]);
const scope = {
  scopeType: z.enum(["organization", "pool", "investment", "resource"]).default("organization"),
  scopeId: z.string().min(1).max(64).nullable().default(null),
};
const scopeIsComplete = (v: { scopeType: string; scopeId: string | null }) =>
  (v.scopeType === "organization") === (v.scopeId === null);
const SCOPE_MESSAGE = "Give an ID for every scope except the whole organization.";
export const futureSchema = z.iso.datetime().refine((t) => Date.parse(t) > Date.now(), "Choose a time in the future.");

export const roleInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  /** A built-in role whose permissions this role also has. */
  parentRoleId: z.string().max(64).nullable().default(null),
  rules: z
    .array(z.object({ permission: permissionSchema, effect, conditions: conditionsSchema.default({}) }))
    .max(200)
    .refine((rules) => new Set(rules.map((r) => r.permission + r.effect)).size === rules.length, "Each permission can appear once."),
});
export const assignRoleSchema = z
  .object({ roleId: z.string().max(64), ...scope, expiresAt: futureSchema.nullable().default(null) })
  .refine(scopeIsComplete, SCOPE_MESSAGE);
export const grantInputSchema = z
  .object({
    permission: permissionSchema,
    effect,
    ...scope,
    conditions: conditionsSchema.default({}),
    expiresAt: futureSchema.nullable().default(null),
    reason: z.string().trim().min(3).max(500),
  })
  .refine(scopeIsComplete, SCOPE_MESSAGE);

export const ruleSchema = z.object({
  permission: permissionSchema,
  effect,
  scopeType: z.enum(["organization", "pool", "investment", "resource"]),
  scopeId: z.string().nullable(),
  conditions: conditionsSchema,
  expiresAt: z.number().int().nullable(),
});
export type Rule = z.infer<typeof ruleSchema>;

export const roleSchema = z.object({
  id: z.string(),
  name: z.string(),
  builtIn: z.boolean(),
  parentRoleId: z.string().nullable(),
  rules: z.array(ruleSchema.pick({ permission: true, effect: true, conditions: true })),
});
export type Role = z.infer<typeof roleSchema>;

export const memberAccessSchema = z.object({
  roles: z.array(
    z.object({ id: z.string(), roleId: z.string(), name: z.string(), scopeType: z.string(), scopeId: z.string().nullable(), expiresAt: z.number().nullable() }),
  ),
  grants: z.array(ruleSchema.extend({ id: z.string(), grantedBy: z.string(), reason: z.string() })),
});
export type MemberAccess = z.infer<typeof memberAccessSchema>;
export const createdSchema = z.object({ id: z.string() });
