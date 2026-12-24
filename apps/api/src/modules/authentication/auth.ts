import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError, getOAuthState } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins/bearer";
import { genericOAuth } from "better-auth/plugins/generic-oauth";
import { drizzle } from "drizzle-orm/d1";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { canEmail, emailInsert, sendEmail } from "../../platform/email";
import { guard, runGuarded } from "../../platform/guard";
import { errorFields, log } from "../../platform/log";
import * as schema from "../../platform/schema";
import { CONNECTIONS_ENDED, endAllConnections } from "../api-access/service";
import { hashPassword, verifyPassword } from "./password";
import { oauthServer } from "./oauth-server";
import { hashSessionTokens } from "./token-adapter";

export const AUTH_PATH = "/api/v1/auth";
const DAY = 24 * 60 * 60;

type Deps = AuditContext & { waitUntil: (work: Promise<unknown>) => void; google?: boolean; bearer?: boolean; oauth?: boolean };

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
  const google =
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
  const plugins = [
    ...google,
    // Reads the session token from the Authorization header. credentials.ts removed the cookies before this.
    ...(deps.bearer ? [bearer()] : []),
    ...(deps.oauth ? [oauthServer] : []),
  ];
  const audit = (action: string, actorId: string, metadata: Record<string, unknown> = {}) =>
    auditInsert(env.DB, deps, { action, actorId, resourceType: "user", resourceId: actorId, metadata });
  // Tokens go in the part of the link after "#", which browsers never send to a server or its logs.
  const link = (path: string, token: string) => `${env.APP_URL}${path}#token=${encodeURIComponent(token)}`;
  /** Set when this Google answer is only to confirm who is there. Our own route writes it into the stored state. */
  const confirming = async () => {
    const state = await getOAuthState();
    return typeof state?.confirmSession === "string" && state.link ? { sessionId: state.confirmSession, userId: state.link.userId } : null;
  };
  const baseAdapter = drizzleAdapter(drizzle(env.DB), {
    provider: "sqlite",
    schema: {
      user: schema.users,
      account: schema.authAccounts,
      session: schema.sessions,
      verification: schema.verifications,
      oauthClient: schema.oauthClients,
      oauthResource: schema.oauthResources,
      oauthClientResource: schema.oauthClientResources,
      oauthConsent: schema.oauthConsents,
      oauthRefreshToken: schema.oauthRefreshTokens,
      oauthAccessToken: schema.oauthAccessTokens,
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
          ...endAllConnections(env.DB, user.id),
          audit("auth.password_reset", user.id, CONNECTIONS_ENDED),
          emailInsert(env.DB, {
            to: user.email,
            subject: "Your password was changed",
            text: "Your password was reset and every device was signed out. Your API keys and connected apps were stopped too. If this was not you, reset it again and contact support.",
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
          // Confirming with a Google account that is not linked yet must fail, not link it.
          before: async (account) => ((await confirming()) ? false : { data: { ...account, ...withoutTokens } }),
          after: async (account) => {
            await audit("auth.sign_in_method_added", account.userId, { method: account.providerId }).run();
          },
        },
        update: {
          before: (account) => Promise.resolve({ data: { ...account, ...withoutTokens } }),
          // Better Auth gets here only when this Google account is already linked to the user who started.
          after: async () => {
            const confirmed = await confirming();
            if (!confirmed) return;
            await runGuarded(env.DB, [
              guard(
                env.DB,
                `EXISTS (SELECT 1 FROM sessions WHERE id = ?1 AND user_id = ?2)
                 AND NOT EXISTS (SELECT 1 FROM totp_credentials WHERE user_id = ?2 AND confirmed_at IS NOT NULL)`,
                confirmed.sessionId, confirmed.userId,
              ),
              env.DB.prepare("UPDATE sessions SET verified_at = ? WHERE id = ?").bind(Date.now(), confirmed.sessionId),
              audit("auth.confirmed_with_google", confirmed.userId),
            ]);
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const user = await env.DB.prepare("SELECT status FROM users WHERE id = ?").bind(session.userId).first<{ status: string }>();
            if (user?.status === "deactivated") throw new APIError("FORBIDDEN", { code: "ACCOUNT_DEACTIVATED", message: "This account is deactivated." });
          },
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
