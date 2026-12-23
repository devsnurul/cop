import { z } from "zod";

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

export const createOrganizationSchema = z.object({ name, slug, timezone: timezone.default("Asia/Dhaka") });
export const updateOrganizationSchema = z.object({ name, timezone });
export const myOrganizationSchema = z.object({ id: z.string(), name: z.string(), slug: z.string(), status: z.enum(["active", "suspended"]) });
export type MyOrganization = z.infer<typeof myOrganizationSchema>;
export const organizationDetailsSchema = z.object({
  id: z.string(), name: z.string(), slug: z.string(), timezone: z.string(), requireMfa: z.boolean(), myMembershipId: z.string(),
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
