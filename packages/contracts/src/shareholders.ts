import { z } from "zod";

const text = (max: number) => z.string().trim().min(2, "Enter at least 2 characters.").max(max);

export const shareholderInputSchema = z.object({
  kind: z.enum(["person", "entity"]),
  legalName: text(200),
  /** National ID, passport or registration number. */
  identityNumber: z.string().trim().max(50).default(""),
  membershipId: z.string().max(64).nullable().default(null),
});
export const representativeInputSchema = z
  .object({
    kind: z.enum(["nominee", "authorized"]),
    name: text(200),
    relation: text(100),
    /** A nominee's share, in hundredths of a percent: 10000 is 100%. */
    shareBp: z.number().int().min(1).max(10_000).nullable().default(null),
  })
  .refine((r) => (r.kind === "nominee") === (r.shareBp !== null), { message: "Give a share for a nominee only.", path: ["shareBp"] });
export const agreementInputSchema = z.object({
  title: text(200), documentId: z.string().max(64), signedOn: z.iso.date(), effectiveFrom: z.iso.date(),
});

export const shareholderSchema = z.object({
  id: z.string(),
  kind: z.enum(["person", "entity"]),
  legalName: z.string(),
  membershipId: z.string().nullable(),
  status: z.enum(["pending", "active", "rejected"]),
  /** An identity document was checked by someone other than its uploader. */
  identityVerified: z.boolean(),
  approvalRequestId: z.string(),
  createdAt: z.iso.datetime(),
});
export type Shareholder = z.infer<typeof shareholderSchema>;
export const shareholderDetailsSchema = shareholderSchema.extend({
  identityNumber: z.string().nullable(),
  /** True when the reader may not see the number. */
  identityNumberHidden: z.boolean(),
  representatives: z.array(
    z.object({ id: z.string(), kind: z.enum(["nominee", "authorized"]), name: z.string(), relation: z.string(), shareBp: z.number().nullable() }),
  ),
  agreements: z.array(
    z.object({
      id: z.string(), title: z.string(), documentId: z.string(), documentVersion: z.number(), signedOn: z.string(), effectiveFrom: z.string(),
      verified: z.boolean(),
    }),
  ),
});
export type ShareholderDetails = z.infer<typeof shareholderDetailsSchema>;

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const documentKindSchema = z.enum(["identity", "agreement", "organization", "other"]);
export const documentFieldsSchema = z.object({
  kind: documentKindSchema,
  title: text(200),
  /** Empty for a document of the organization itself. */
  shareholderId: z.string().max(64).optional(),
});
export const documentSchema = z.object({
  id: z.string(),
  kind: documentKindSchema,
  title: z.string(),
  shareholderId: z.string().nullable(),
  versions: z.array(
    z.object({
      version: z.number(), fileName: z.string(), mime: z.string(), size: z.number(), uploadedByName: z.string(), at: z.iso.datetime(),
      review: z.object({ result: z.enum(["verified", "rejected"]), reason: z.string() }).nullable(),
    }),
  ),
});
export type Document = z.infer<typeof documentSchema>;
export const documentReviewSchema = z
  .object({ result: z.enum(["verified", "rejected"]), reason: z.string().trim().max(1000).default("") })
  .refine((r) => r.result === "verified" || r.reason.length > 0, { message: "Give a reason.", path: ["reason"] });
export const downloadLinkSchema = z.object({ url: z.string() });
