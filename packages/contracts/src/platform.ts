import { z } from "zod";
import { reasonSchema } from "./accounting";
import { announcementSchema, auditEventSchema } from "./reports";
import { futureSchema } from "./permissions";

const { reason } = reasonSchema.shape;
const search = z.string().trim().max(100).default("");
const organizationStatus = z.enum(["active", "suspended"]);
const userStatus = z.enum(["active", "deactivated"]);
const planKey = z.string().regex(/^[a-z0-9-]{2,30}$/, "Use 2 to 30 lowercase letters, numbers or dashes.");
const count = z.number().int().min(1);

export const pageQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().regex(/^\d{1,15}\.[\w-]{1,64}$/, "This page does not exist.").optional(),
});

const series = z.array(z.object({ /** UTC, YYYY-MM-DD */ day: z.string(), count: z.number() }));
export const platformOverviewSchema = z.object({
  organizations: z.number(), suspendedOrganizations: z.number(), users: z.number(), deactivatedUsers: z.number(),
  documents: z.number(), storageBytes: z.number(), databaseBytes: z.number(),
  messagesWaiting: z.number(), oldestMessageMinutes: z.number(),
  /** Not delivered after an hour, so every quick retry failed. They are tried again each hour. */
  messagesFailed: z.number(),
  pendingRecoveries: z.number(),
  /** The last 30 days, oldest first. Active means they signed in or changed something that day. */
  signUps: series, activeUsers: series,
  integrity: z.object({ checkedAt: z.iso.datetime(), problems: z.array(z.object({ problem: z.string(), orgIds: z.array(z.string()) })) }).nullable(),
});

export const planLimitsSchema = z.object({ members: count, funds: count, storageBytes: count });
export const planInputSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60),
  limits: planLimitsSchema,
  active: z.boolean(),
  /** In poisha. Null when no price is decided. Nothing is charged. */
  price: z.string().regex(/^\d{1,15}$/).nullable(),
  reason,
});
export const planSchema = planInputSchema.omit({ reason: true }).extend({ key: z.string(), organizations: z.number() });
export type Plan = z.infer<typeof planSchema>;
export const planKeySchema = z.object({ key: planKey });
export const planChangeSchema = z.object({ planKey, reason });

export const platformOrganizationQuerySchema = pageQuerySchema.extend({ search, status: organizationStatus.optional(), plan: planKey.optional() });
export const platformOrganizationSchema = z.object({
  id: z.string(), name: z.string(), slug: z.string(), status: organizationStatus, members: z.number(), createdAt: z.iso.datetime(),
  planKey: z.string(), lastActivityAt: z.iso.datetime().nullable(),
});
export const platformOrganizationDetailsSchema = platformOrganizationSchema.extend({
  timezone: z.string(), requireMfa: z.boolean(), suspendedMembers: z.number(), documents: z.number(),
  plan: planSchema.omit({ organizations: true }),
  /** Against `plan.limits`. Members are active ones only. */
  usage: z.object({ members: z.number(), funds: z.number(), storageBytes: z.number() }),
});
export const platformStatusSchema = z.object({ status: organizationStatus, reason });

export const platformUserQuerySchema = pageQuerySchema.extend({ search, status: userStatus.optional() });
export const platformUserSchema = z.object({
  id: z.string(), name: z.string(), email: z.string(), status: userStatus, mfaEnabled: z.boolean(), platformAdmin: z.boolean(),
  /** Active memberships. */
  organizations: z.number(), createdAt: z.iso.datetime(), lastActivityAt: z.iso.datetime().nullable(),
});
export const platformUserDetailsSchema = platformUserSchema.omit({ organizations: true }).extend({
  signInMethods: z.array(z.enum(["password", "google"])),
  organizations: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string(), membershipStatus: z.enum(["active", "suspended", "ended"]), roles: z.array(z.string()) })),
  sessions: z.array(z.object({ id: z.string(), userAgent: z.string().nullable(), createdAt: z.iso.datetime(), expiresAt: z.iso.datetime() })),
});
export const platformUserStatusSchema = z.object({ status: userStatus, reason });

export const platformAdministratorSchema = z.object({ userId: z.string(), name: z.string(), email: z.string(), status: userStatus, mfaEnabled: z.boolean(), since: z.iso.datetime() });
/** Signing someone out everywhere also ends their API keys and connected AI apps, in every organization. */
export const signedOutSchema = z.object({ done: z.literal(true), keysEnded: z.number().int(), appsEnded: z.number().int() });
export const platformAdministratorInputSchema = z.object({ userId: z.string().max(64), reason });

export const platformAuditQuerySchema = pageQuerySchema.extend({
  /** The start of an action name, such as `platform.` or `auth.mfa`. */
  action: z.string().max(60).default(""),
  actorId: z.string().max(64).optional(), organizationId: z.string().max(64).optional(), result: z.enum(["ok", "denied"]).optional(),
  from: z.iso.datetime().optional(), to: z.iso.datetime().optional(),
});
export const platformAuditEventSchema = auditEventSchema.extend({ actorId: z.string().nullable(), organizationId: z.string().nullable(), organizationName: z.string().nullable() });

export const platformAnnouncementInputSchema = announcementSchema
  .extend({
    /** Null for everyone. */
    organizationId: z.string().max(64).nullable().default(null),
    /** Now, when left out. */
    startsAt: z.iso.datetime().optional(),
    endsAt: futureSchema,
  })
  .refine((a) => !a.startsAt || Date.parse(a.startsAt) < Date.parse(a.endsAt), { message: "The end must be after the start.", path: ["endsAt"] });
export const currentAnnouncementSchema = z.object({ id: z.string(), title: z.string(), body: z.string(), startsAt: z.iso.datetime(), endsAt: z.iso.datetime() });
export const platformAnnouncementSchema = currentAnnouncementSchema.extend({
  organizationId: z.string().nullable(), organizationName: z.string().nullable(), createdByName: z.string(), createdAt: z.iso.datetime(),
});
