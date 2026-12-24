import { z } from "zod";
import { amountSchema } from "./money";

const id = z.string().min(1).max(64);
export const dateSchema = z.iso.date("Choose a date.");
export const accountTypeSchema = z.enum(["asset", "liability", "equity", "income", "expense"]);
export const accountInputSchema = z.object({
  code: z.string().regex(/^\d{3,8}$/, "Use 3 to 8 digits."),
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(100),
  type: accountTypeSchema,
});
/** `control` accounts are moved only by contributions, investments and similar records, never by hand. */
export const accountSchema = accountInputSchema.extend({ id: z.string(), control: z.boolean() });
export type Account = z.infer<typeof accountSchema>;

export const periodInputSchema = z
  .object({ startDate: dateSchema, endDate: dateSchema })
  .refine((p) => p.startDate <= p.endDate, { path: ["endDate"], message: "The end must be after the start." });
export const periodSchema = z.object({ id: z.string(), startDate: z.string(), endDate: z.string(), status: z.enum(["open", "closed"]) });
export type Period = z.infer<typeof periodSchema>;
export const reasonSchema = z.object({ reason: z.string().trim().min(3, "Give a reason.").max(500) });

export const MAX_OPENING_LINES = 300;
const entryLineSchema = z
  .object({ accountId: id, poolId: id.nullable().default(null), debit: amountSchema.nullable().default(null), credit: amountSchema.nullable().default(null) })
  .refine((l) => (l.debit === null) !== (l.credit === null), "Each line has a debit or a credit, not both.");
const total = (lines: { debit: string | null; credit: string | null; poolId: string | null }[], side: "debit" | "credit", pool: string | null) =>
  lines.filter((l) => l.poolId === pool).reduce((sum, l) => sum + BigInt(l[side] ?? "0"), 0n);
export const entryInputSchema = z.object({
  date: dateSchema,
  description: z.string().trim().min(3, "Describe the entry.").max(500),
  lines: z
    .array(entryLineSchema)
    .min(2, "An entry needs at least two lines.")
    .max(100)
    .refine((lines) => [...new Set(lines.map((l) => l.poolId))].every((pool) => total(lines, "debit", pool) === total(lines, "credit", pool)), "Debits and credits must be equal."),
});

/** The balances of old books, for one fund or for the organization itself. Capital says whose it is, and an investment which one it is. */
export const openingInputSchema = z.object({
  poolId: id.nullable().default(null),
  date: dateSchema,
  lines: z
    .array(z.object({
      accountId: id, shareholderId: id.nullable().default(null), investmentId: id.nullable().default(null),
      units: z.string().regex(/^[1-9]\d{0,15}$/, "Enter a number of units above zero.").nullable().default(null),
      debit: amountSchema.nullable().default(null), credit: amountSchema.nullable().default(null),
    }).refine((l) => (l.debit === null) !== (l.credit === null), "Each line has a debit or a credit, not both."))
    .min(2, "An entry needs at least two lines.")
    .max(MAX_OPENING_LINES)
    .refine((lines) => total(lines.map((l) => ({ ...l, poolId: null })), "debit", null) === total(lines.map((l) => ({ ...l, poolId: null })), "credit", null), "Debits and credits must be equal."),
});
export const reversalInputSchema = reasonSchema.extend({ date: dateSchema });

export const entrySchema = z.object({
  id: z.string(), entryNo: z.number(), date: z.string(), description: z.string(), sourceType: z.string(),
  reversalOf: z.string().nullable(), reversed: z.boolean(),
  lines: z.array(z.object({ accountCode: z.string(), accountName: z.string(), poolId: z.string().nullable(), debit: z.string(), credit: z.string() })),
});
export type Entry = z.infer<typeof entrySchema>;
export const trialBalanceSchema = z.object({
  date: z.string(),
  accounts: z.array(accountSchema.extend({ debit: z.string(), credit: z.string() })),
  totalDebit: z.string(),
  totalCredit: z.string(),
});

export const shareClassInputSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60),
  authorizedShares: z.string().regex(/^[1-9]\d{0,14}$/, "Enter a whole number."),
});
export const shareClassSchema = shareClassInputSchema.extend({ id: z.string(), issuedShares: z.string() });
export type ShareClass = z.infer<typeof shareClassSchema>;
export const shareChangeSchema = z
  .object({
    kind: z.enum(["issue", "transfer", "cancel"]),
    shareClassId: id,
    shareholderId: id,
    /** The receiver of a transfer. */
    toShareholderId: id.nullable().default(null),
    shares: z.string().regex(/^[1-9]\d{0,14}$/, "Enter a whole number."),
    effectiveDate: dateSchema,
    reason: reasonSchema.shape.reason,
  })
  .refine((c) => (c.kind === "transfer") === (c.toShareholderId !== null) && c.toShareholderId !== c.shareholderId, { path: ["toShareholderId"], message: "Choose who receives the shares, for a transfer only." });
export const holdingsSchema = z.object({
  date: z.string(),
  totalShares: z.string(),
  holders: z.array(z.object({ shareholderId: z.string(), legalName: z.string(), shares: z.string() })),
});
export const shareHistorySchema = z.array(
  z.object({ id: z.string(), shareholderId: z.string(), legalName: z.string(), kind: z.enum(["issue", "transfer", "cancel"]), shares: z.string(), effectiveDate: z.string() }),
);
