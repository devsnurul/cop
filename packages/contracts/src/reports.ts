import { z } from "zod";
import { dateSchema } from "./accounting";
import { fundSchema, investmentSchema } from "./capital";

const money = z.string();
const lineSchema = z.object({ code: z.string(), name: z.string(), amount: money });
export const reportRangeSchema = z.object({ from: dateSchema, to: dateSchema, poolId: z.string().max(64).optional() });
export const financialStatementsSchema = z.object({
  from: z.string(), to: z.string(),
  income: z.object({ income: z.array(lineSchema), expenses: z.array(lineSchema), grossProfit: money, netProfit: money }),
  balance: z.object({
    assets: z.array(lineSchema), liabilities: z.array(lineSchema), equity: z.array(lineSchema),
    /** Profit that is not moved to retained earnings yet. */
    profitToDate: money, totalAssets: money, totalLiabilities: money, totalEquity: money,
  }),
  cash: z.object({ opening: money, closing: money, groups: z.array(z.object({ group: z.enum(["operating", "investing", "financing"]), lines: z.array(z.object({ source: z.string(), amount: money })), total: money })) }),
});
export type FinancialStatements = z.infer<typeof financialStatementsSchema>;

export const shareholderStatementSchema = z.object({
  legalName: z.string(), date: z.string(),
  shares: z.array(z.object({ className: z.string(), shares: z.string(), total: z.string() })),
  funds: z.array(z.object({
    poolId: z.string(), name: z.string(), units: z.string(), totalUnits: z.string(), value: money, withdrawable: money, capital: money, contributed: money, outstanding: money, withdrawn: money, profitPaid: money,
  })),
  movements: z.array(z.object({ date: z.string(), kind: z.enum(["contribution", "withdrawal", "capital_return", "distribution"]), fund: z.string().nullable(), amount: money, note: z.string() })),
});
export type ShareholderStatement = z.infer<typeof shareholderStatementSchema>;

export const dashboardSchema = z.object({
  totals: z.object({ assets: money, liabilities: money, equity: money, capital: money, cash: money, invested: money, investmentValue: money, paperChange: money, realizedProfit: money, expenses: money, outstanding: money, payable: money }),
  pendingApprovals: z.number(),
  months: z.array(z.object({ month: z.string(), income: money, expenses: money, profit: money, cash: money })),
  funds: z.array(fundSchema),
  investments: z.array(investmentSchema),
  risks: z.array(z.string()),
  /** An estimate, from what is agreed and the average of recent months. Never a promise. */
  forecast: z.array(z.object({ month: z.string(), expectedIn: money, expectedOut: money, usualProfit: money, cash: money })),
});
export type Dashboard = z.infer<typeof dashboardSchema>;

export const EXPORTS = ["trial-balance", "ledger", "contributions", "commitments", "payouts", "distributions", "investments", "ownership", "audit-log"] as const;
export const exportNameSchema = z.enum(EXPORTS);
export type ExportName = z.infer<typeof exportNameSchema>;

export const auditEventSchema = z.object({
  id: z.string(), at: z.iso.datetime(), actorName: z.string().nullable(), action: z.string(), resourceType: z.string().nullable(), resourceId: z.string().nullable(),
  result: z.enum(["ok", "denied"]), metadata: z.record(z.string(), z.unknown()),
});

export const NOTIFICATION_KINDS = ["approval_needed", "request_decided", "capital_call", "money", "announcement"] as const;
const kind = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof kind>;
export const notificationSchema = z.object({ id: z.string(), kind, organizationName: z.string(), title: z.string(), path: z.string(), read: z.boolean(), at: z.iso.datetime() });
export const notificationListSchema = z.object({
  unread: z.number(),
  /** About the person's own account. Used only by a site that cannot send email. */
  account: z.array(z.object({ id: z.string(), title: z.string(), body: z.string(), read: z.boolean(), at: z.iso.datetime() })),
  items: z.array(notificationSchema),
});
/** Whether each kind is also sent by email. Security emails can't be turned off. */
export const notificationPreferencesSchema = z.record(kind, z.boolean());
export const announcementSchema = z.object({ title: z.string().trim().min(3, "Enter at least 3 characters.").max(150), body: z.string().trim().min(3, "Write the announcement.").max(3000) });
export const announcementListSchema = z.array(announcementSchema.extend({ id: z.string(), authorName: z.string(), at: z.iso.datetime() }));

export const platformOrganizationSchema = z.object({ id: z.string(), name: z.string(), slug: z.string(), status: z.enum(["active", "suspended"]), members: z.number(), createdAt: z.iso.datetime() });
export const platformStatusSchema = z.object({ status: z.enum(["active", "suspended"]), reason: z.string().trim().min(3, "Give a reason.").max(500) });
export const platformOverviewSchema = z.object({
  organizations: z.number(), users: z.number(), documents: z.number(), storageBytes: z.number(), messagesWaiting: z.number(), oldestMessageMinutes: z.number(), pendingRecoveries: z.number(),
});
