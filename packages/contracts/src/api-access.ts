import { z } from "zod";
import { futureSchema } from "./permissions";

/** `read` sees what the person may see. `draft` can also ask for a contribution, withdrawal or expense, which someone else must approve. */
export const apiScopeSchema = z.enum(["read", "draft"]);
export type ApiScope = z.infer<typeof apiScopeSchema>;

const inOneYear = () => new Date().setUTCFullYear(new Date().getUTCFullYear() + 1);
export const apiKeyInputSchema = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters.").max(60)
    .refine((text) => !/[\p{Cc}\p{Zl}\p{Zp}\p{Bidi_Control}]/u.test(text), "Use one line of ordinary text."),
  scope: apiScopeSchema,
  expiresAt: futureSchema.refine((t) => Date.parse(t) <= inOneYear(), "Choose a time within one year."),
});
/** The only time the key is shown. */
export const apiKeyCreatedSchema = z.object({ id: z.string(), key: z.string() });
const connection = {
  id: z.string(), scope: apiScopeSchema,
  /** Made by the person who is reading the list. */
  mine: z.boolean(),
  ownerName: z.string(), createdAt: z.iso.datetime(), expiresAt: z.iso.datetime(), lastUsedAt: z.iso.datetime().nullable(),
};
export const apiKeySchema = z.object({
  ...connection, name: z.string(),
  /** The first characters of the key. */
  prefix: z.string(), status: z.enum(["active", "expired", "revoked"]),
});
export type ApiKey = z.infer<typeof apiKeySchema>;
/** `appName` is what the app calls itself. Nobody checked it. */
export const connectedAppSchema = z.object({ ...connection, appName: z.string() });
export type ConnectedApp = z.infer<typeof connectedAppSchema>;

/** The part of the /connect address after the "?", exactly as it arrived. */
const query = z.string().min(1).max(4000);
export const connectRequestSchema = z.object({ query });
export const connectViewSchema = z.object({
  appName: z.string(),
  /** Where the person is sent afterwards. More telling than the name, which the app chose itself. */
  redirectHost: z.string(),
  scopes: z.array(apiScopeSchema),
  organizations: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const connectDecisionSchema = z.discriminatedUnion("accept", [
  z.object({ accept: z.literal(true), query, organizationId: z.string().min(1).max(64), scope: apiScopeSchema }),
  z.object({ accept: z.literal(false), query }),
]);

/** RFC 7636 calls for 43 to 128 of these characters. A SHA-256 challenge is always 43. */
const base64url = /^[\w-]+$/;
export const mobileAuthorizeSchema = z.object({
  redirectUri: z.string().min(1).max(500),
  codeChallenge: z.string().length(43).regex(base64url),
  /** Comes back with the code, so the app can tell that the answer belongs to its own question. */
  state: z.string().min(8).max(200),
  /** The app needs a check from the last five minutes, for an action that answered STEP_UP_REQUIRED. */
  recent: z.boolean().optional(),
});
export const mobileTokenRequestSchema = z.object({
  code: z.string().min(1).max(200),
  codeVerifier: z.string().min(43).max(128).regex(/^[\w.~-]+$/),
  redirectUri: z.string().min(1).max(500),
});
export const mobileTokenSchema = z.object({ token: z.string(), expiresAt: z.iso.datetime() });
