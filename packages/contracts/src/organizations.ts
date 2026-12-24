import { z } from "zod";
import { futureSchema } from "./permissions";

const timezone = z.string().max(64).refine((tz) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}, "Choose a valid timezone.");
const name = z.string().trim().min(2, "Enter at least 2 characters.").max(120);
const slug = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, "Use 3 to 40 lowercase letters, numbers or dashes.");
const message = z.string().trim().min(1, "Write a message.").max(2000);

/** What an organization is. It only picks the first set of tools and the words on the page. */
export const ORGANIZATION_KINDS = ["investment", "sports_club", "club", "association", "other"] as const;
export const organizationKindSchema = z.enum(ORGANIZATION_KINDS);
export type OrganizationKind = z.infer<typeof organizationKindSchema>;
/** Groups of pages. Turning one off hides its pages and keeps its records. Permissions decide what someone may do, never this. */
export const FEATURES = ["investing", "people", "events", "teams", "committee"] as const;
export type Feature = (typeof FEATURES)[number];
const features = z.array(z.enum(FEATURES)).max(FEATURES.length).refine((f) => new Set(f).size === f.length, "Each one can appear once.");
export const DEFAULT_FEATURES: Record<OrganizationKind, Feature[]> = {
  investment: ["investing"],
  sports_club: ["people", "events", "teams", "committee"],
  club: ["people", "events", "committee"],
  association: ["people", "events", "committee"],
  other: ["people", "events"],
};

export const createOrganizationSchema = z.object({ name, slug, timezone: timezone.default("Asia/Dhaka"), kind: organizationKindSchema.default("investment") });
export const updateOrganizationSchema = z.object({ name, timezone, kind: organizationKindSchema, features });
export const myOrganizationSchema = z.object({ id: z.string(), name: z.string(), slug: z.string(), status: z.enum(["active", "suspended"]), kind: organizationKindSchema });
export type MyOrganization = z.infer<typeof myOrganizationSchema>;
export const organizationDetailsSchema = z.object({
  id: z.string(), name: z.string(), slug: z.string(), timezone: z.string(), requireMfa: z.boolean(), myMembershipId: z.string(),
  kind: organizationKindSchema, features: z.array(z.enum(FEATURES)),
});
export type OrganizationDetails = z.infer<typeof organizationDetailsSchema>;

export const applySchema = z.object({ slug, message });
export const messageSchema = z.object({ message });
export const applicationSchema = z.object({
  id: z.string(),
  organizationName: z.string(),
  applicantName: z.string(),
  applicantEmail: z.string(),
  status: z.enum(["submitted", "info_requested", "approved", "rejected", "withdrawn"]),
  /** Decide it under /approvals with this ID. */
  approvalRequestId: z.string(),
  createdAt: z.iso.datetime(),
  messages: z.array(z.object({ fromApplicant: z.boolean(), body: z.string(), at: z.iso.datetime() })),
});
export type Application = z.infer<typeof applicationSchema>;

export const memberSchema = z.object({
  id: z.string(), name: z.string(), email: z.string(), status: z.enum(["active", "suspended", "ended"]),
  department: z.string().nullable(), roles: z.array(z.string()), joinedAt: z.iso.datetime(),
});
export type Member = z.infer<typeof memberSchema>;
export const memberStatusSchema = z.object({ status: memberSchema.shape.status, reason: z.string().trim().min(3, "Give a reason.").max(500) });

const MAX_INVITATION_DAYS = 30;
export const invitationInputSchema = z.object({
  expiresAt: futureSchema.refine((t) => Date.parse(t) <= Date.now() + MAX_INVITATION_DAYS * 86_400_000, `Choose a time within ${MAX_INVITATION_DAYS} days.`),
  maxUses: z.number().int().min(1).max(500).default(1),
  /** Given to everyone who joins with the link. */
  roleId: z.string().max(64).nullable().default(null),
});
/** The only time the link is shown. */
export const invitationCreatedSchema = z.object({ id: z.string(), url: z.url() });
export const invitationSchema = z.object({
  id: z.string(), roleId: z.string().nullable(), roleName: z.string().nullable(), maxUses: z.number(), uses: z.number(),
  status: z.enum(["active", "used", "expired", "revoked"]), createdByName: z.string(), expiresAt: z.iso.datetime(), createdAt: z.iso.datetime(),
});
export type Invitation = z.infer<typeof invitationSchema>;
export const invitationViewSchema = z.object({ organizationName: z.string(), roleName: z.string().nullable(), expiresAt: z.iso.datetime() });
export const invitationAcceptedSchema = z.object({ organizationId: z.string() });
