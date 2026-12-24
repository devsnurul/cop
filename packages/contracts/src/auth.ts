import { z } from "zod";

const email = z.email("Enter a valid email address.").max(254);
const newPassword = z.string().min(12, "Use at least 12 characters.").max(128, "Use at most 128 characters.");
const token = z.string().min(1).max(2048);

export const registerSchema = z.object({ name: z.string().trim().min(1, "Enter your name.").max(100), email, password: newPassword });
export const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password.").max(128) });
export const emailSchema = z.object({ email });
export const tokenSchema = z.object({ token });
export const resetPasswordSchema = z.object({ token, password: newPassword });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1, "Enter your current password.").max(128), newPassword });
export const totpCodeSchema = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6 digits.") });
export const recoveryCodeSchema = z.object({ code: z.string().trim().min(1, "Enter a recovery code.").max(64) });

export const doneSchema = z.object({ done: z.literal(true) });
export const loginResultSchema = z.object({ mfaRequired: z.boolean() });
/** A page of this site to come back to after Google. Never another site. Long enough for /connect, which carries an app's whole request. */
export const returnToSchema = z.object({ returnTo: z.string().max(4100).regex(/^\/(?![/\\])[^\\\s]*$/, "Give a page of this site, such as /security.") });
export const redirectSchema = z.object({ url: z.url() });
/** `email` is off when the site cannot send email. Then there are no passwords, because nobody could confirm or reset one. */
export const providersSchema = z.object({ google: z.boolean(), email: z.boolean() });
export const enrollmentSchema = z.object({ secret: z.string(), qrSvg: z.string() });
export const recoveryCodesSchema = z.object({ recoveryCodes: z.array(z.string()) });

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  mfaEnabled: z.boolean(),
  /** May use /platform. */
  platformAdmin: z.boolean(),
  /** A new address waiting to replace the current one. */
  pendingEmail: z.string().nullable(),
  recoveryCodesLeft: z.number().int(),
  signInMethods: z.array(z.enum(["password", "google"])),
});
export type Me = z.infer<typeof meSchema>;

export const sessionListSchema = z.array(
  z.object({
    id: z.string(),
    current: z.boolean(),
    createdAt: z.iso.datetime(),
    ipAddress: z.string().nullable(),
    userAgent: z.string().nullable(),
  }),
);
export type SessionList = z.infer<typeof sessionListSchema>;

export const recoveryDecisionSchema = z.object({
  /** How the person's identity was checked. Never put document numbers here. */
  evidenceNote: z.string().trim().min(10).max(1000),
});
export const recoveryListSchema = z.array(
  z.object({
    id: z.string(),
    userName: z.string(),
    userEmail: z.string(),
    status: z.enum(["requested", "waiting"]),
    approvals: z.number().int(),
    availableAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
  }),
);
