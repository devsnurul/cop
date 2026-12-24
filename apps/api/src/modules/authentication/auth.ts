import { betterAuth, type BetterAuthOptions } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { drizzle } from "drizzle-orm/d1";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { canEmail, emailInsert, sendEmail } from "../../platform/email";
import { errorFields, log } from "../../platform/log";
import * as schema from "../../platform/schema";
import { hashPassword, verifyPassword } from "./password";
import { hashSessionTokens } from "./token-adapter";

export const AUTH_PATH = "/api/v1/auth";
const DAY = 24 * 60 * 60;

type Deps = AuditContext & { waitUntil: (work: Promise<unknown>) => void; google?: boolean };

const withoutTokens = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
};

/**
 * Better Auth, used only through our own routes. Its own endpoints are not exposed, except the
 * OAuth callback. Attempt limits, 2FA and step-up are in this module, not in Better Auth.
 */
export function createAuth(env: Env, deps: Deps) {
  // Better Auth's built-in Google provider sends no nonce, so Google uses the OpenID Connect adapter.
  // The adapter fetches Google's settings when it is created, so only the Google routes load it.
  const plugins =
    deps.google && env.GOOGLE_CLIENT_SECRET
      ? [
          genericOAuth({
            config: [
              {
                providerId: "google",
                clientId: env.GOOGLE_CLIENT_ID,
                clientSecret: env.GOOGLE_CLIENT_SECRET,
                discoveryUrl: "https://accounts.google.com/.well-known/openid-configuration",
                requireIdTokenVerification: true,
                scopes: ["openid", "email", "profile"],
                prompt: "select_account",
              },
            ],
          }),
        ]
      : [];
  const audit = (action: string, actorId: string, metadata: Record<string, unknown> = {}) =>
    auditInsert(env.DB, deps, { action, actorId, resourceType: "user", resourceId: actorId, metadata });
  // Tokens go in the part of the link after "#", which browsers never send to a server or its logs.
  const link = (path: string, token: string) => `${env.APP_URL}${path}#token=${encodeURIComponent(token)}`;
  const baseAdapter = drizzleAdapter(drizzle(env.DB), {
    provider: "sqlite",
    schema: {
      user: schema.users,
      account: schema.authAccounts,
      session: schema.sessions,
      verification: schema.verifications,
    },
  });

  return betterAuth({
    baseURL: env.APP_URL,
    basePath: AUTH_PATH,
    secret: env.AUTH_SECRET,
    trustedOrigins: [env.APP_URL],
    telemetry: { enabled: false },
    // Its messages can contain emails, so only its error text is logged.
    logger: { level: "error", log: (_level, message) => log("error", "auth.library", { message }) },
    database: (options: BetterAuthOptions) => hashSessionTokens(baseAdapter(options)),
    rateLimit: { enabled: false },
    onAPIError: { errorURL: `${env.APP_URL}/login` },
    session: { expiresIn: 7 * DAY, updateAge: DAY, freshAge: 0 },
    verification: { storeIdentifier: "hashed" },
    emailAndPassword: {
      enabled: canEmail(env),
      autoSignIn: false,
      requireEmailVerification: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
      password: { hash: hashPassword, verify: verifyPassword },
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) =>
        sendEmail(env, {
          to: user.email,
          subject: "Reset your password",
          text: `Use this link within 30 minutes to choose a new password:\n\n${link("/reset-password", token)}\n\nIf you did not ask for this, ignore this email.`,
        }),
      onPasswordReset: async ({ user }) => {
        await env.DB.batch([
          audit("auth.password_reset", user.id),
          emailInsert(env.DB, {
            to: user.email,
            subject: "Your password was changed",
            text: "Your password was reset and every device was signed out. If this was not you, reset it again and contact support.",
          }),
        ]);
      },
      onExistingUserSignUp: ({ user }) =>
        sendEmail(env, {
          to: user.email,
          subject: "You already have an account",
          text: `Someone tried to register with this email. You already have an account, so sign in at ${env.APP_URL}/login or reset your password there.`,
        }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true,
      expiresIn: 60 * 60,
      sendVerificationEmail: ({ user, token }) =>
        sendEmail(env, {
          to: user.email,
          subject: "Confirm your email",
          text: `Confirm your email within one hour:\n\n${link("/verify-email", token)}\n\nIf you did not create this account, do not open the link.`,
        }),
    },
    plugins,
    account: {
      storeStateStrategy: "database",
      accountLinking: { enabled: true, disableImplicitLinking: true, allowDifferentEmails: true },
    },
    databaseHooks: {
      account: {
        create: {
          before: (account) => Promise.resolve({ data: { ...account, ...withoutTokens } }),
          after: async (account) => {
            await audit("auth.sign_in_method_added", account.userId, { method: account.providerId }).run();
          },
        },
        update: { before: (account) => Promise.resolve({ data: { ...account, ...withoutTokens } }) },
      },
      session: {
        create: {
          after: async (session) => {
            await audit("auth.signed_in", session.userId).run();
          },
        },
      },
    },
    advanced: {
      cookiePrefix: "__Host-cop",
      useSecureCookies: false, // This would add "__Secure-" in front of the "__Host-" prefix.
      defaultCookieAttributes: { secure: true, httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      backgroundTasks: {
        handler: (work) =>
          deps.waitUntil(work.catch((error: unknown) => log("error", "auth.background", errorFields(error)))),
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
