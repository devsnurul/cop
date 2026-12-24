import * as contracts from "@cop/contracts";
import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app";
import { canEmail } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { jsonBody, responds } from "../../platform/openapi";
import { defaultHook } from "../../platform/validation";
import * as emailChange from "./email-change";
import * as mfa from "./mfa";
import * as recovery from "./recovery";
import * as service from "./service";
import { auditContext, copyCookies, getAuth, requireRecentCheck, requireSession, requireSignIn } from "./session";

const done = { done: true as const };
const reply = <T>(c: Context<AppEnv>, data: T) => c.json({ data, meta: { requestId: c.get("requestId") } }, 200);

// Approximate, per location. The exact limits are the attempt counts in the database.
export const limitByIp: MiddlewareHandler<AppEnv> = async (c, next) => {
  const ip = c.req.header("cf-connecting-ip");
  if (ip && !(await c.env.AUTH_LIMIT.limit({ key: ip })).success) {
    throw new AppError(429, "TOO_MANY_REQUESTS", "Too many requests. Wait a minute and try again.");
  }
  await next();
};

const post = <const P extends string, B extends z.ZodType, R extends z.ZodType>(
  path: P,
  summary: string,
  body: B,
  data: R,
  middleware: MiddlewareHandler<AppEnv>,
) => createRoute({ method: "post", path, summary, middleware, request: jsonBody(body), responses: responds(data) });
const act = <const P extends string, R extends z.ZodType>(
  path: P,
  summary: string,
  data: R,
  middleware: MiddlewareHandler<AppEnv>,
) => createRoute({ method: "post", path, summary, middleware, responses: responds(data) });

const { doneSchema } = contracts;

function requireGoogle(c: Context<AppEnv>) {
  if (!c.env.GOOGLE_CLIENT_ID || !c.env.GOOGLE_CLIENT_SECRET) {
    throw new AppError(404, "NOT_FOUND", "Google sign-in is not set up.");
  }
}

/** For someone who is signed in. With `confirmSession` it only checks who is there, and links nothing: see auth.ts. */
async function linkGoogle(c: Context<AppEnv>, returnTo: string, additionalData: { confirmSession?: string } = {}) {
  requireGoogle(c);
  const page = `${c.env.APP_URL}${returnTo}`;
  const { headers, response } = await getAuth(c, { google: true }).api.linkSocialAccount({
    body: { provider: "google", callbackURL: page, errorCallbackURL: page, additionalData },
    headers: c.req.raw.headers,
    returnHeaders: true,
  });
  copyCookies(c, headers);
  return { url: response.url };
}

const accounts = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: "/auth/providers", summary: "Available sign-in providers", responses: responds(contracts.providersSchema) }),
    (c) => reply(c, { google: Boolean(c.env.GOOGLE_CLIENT_ID && c.env.GOOGLE_CLIENT_SECRET), email: canEmail(c.env) }),
  )
  .openapi(post("/auth/register", "Create an account", contracts.registerSchema, doneSchema, limitByIp), async (c) => {
    await getAuth(c).api.signUpEmail({ body: c.req.valid("json"), headers: c.req.raw.headers });
    return reply(c, done);
  })
  .openapi(post("/auth/verify-email", "Confirm an email", contracts.tokenSchema, doneSchema, limitByIp), async (c) => {
    // No cookies are passed, so the link works whoever is signed in on this device.
    await service.useLink(() => getAuth(c).api.verifyEmail({ query: c.req.valid("json"), headers: new Headers() }));
    return reply(c, done);
  })
  .openapi(post("/auth/login", "Sign in with a password", contracts.loginSchema, contracts.loginResultSchema, limitByIp), async (c) => {
    const { headers, mfaRequired } = await service.signIn(
      c.env, auditContext(c), getAuth(c), c.req.valid("json"), c.req.raw.headers,
    );
    copyCookies(c, headers);
    return reply(c, { mfaRequired });
  })
  .openapi(act("/auth/logout", "Sign out", doneSchema, requireSignIn), async (c) => {
    const { headers } = await getAuth(c).api.signOut({ headers: c.req.raw.headers, returnHeaders: true });
    copyCookies(c, headers);
    return reply(c, done);
  })
  .openapi(post("/auth/password/forgot", "Email a password reset link", contracts.emailSchema, doneSchema, limitByIp), async (c) => {
    await getAuth(c).api.requestPasswordReset({ body: c.req.valid("json") });
    return reply(c, done);
  })
  .openapi(post("/auth/password/reset", "Choose a new password", contracts.resetPasswordSchema, doneSchema, limitByIp), async (c) => {
    const { token, password } = c.req.valid("json");
    await service.useLink(() => getAuth(c).api.resetPassword({ body: { token, newPassword: password } }));
    return reply(c, done);
  })
  .openapi(post("/auth/password/change", "Change the password", contracts.changePasswordSchema, doneSchema, requireSession), async (c) => {
    await service.changePassword(
      c.env, auditContext(c), getAuth(c), c.get("session"), c.req.valid("json"), c.req.raw.headers,
    );
    return reply(c, done);
  })
  .openapi(
    post("/auth/password/confirm", "Confirm it is you with a password", contracts.loginSchema.pick({ password: true }), doneSchema, requireSession),
    async (c) => {
      await service.confirmPassword(c.env, getAuth(c), c.get("session"), c.req.valid("json").password, c.req.raw.headers);
      return reply(c, done);
    },
  )
  .openapi(
    createRoute({
      method: "post", path: "/auth/google/start", summary: "Start Google sign-in", middleware: limitByIp,
      request: { body: { required: false, content: { "application/json": { schema: contracts.returnToSchema.partial() } } } }, responses: responds(contracts.redirectSchema),
    }),
    async (c) => {
      requireGoogle(c);
      const { headers, response } = await getAuth(c, { google: true }).api.signInSocial({
        body: { provider: "google", callbackURL: `${c.env.APP_URL}${c.req.valid("json").returnTo ?? "/security"}`, errorCallbackURL: `${c.env.APP_URL}/login` },
        headers: c.req.raw.headers,
        returnHeaders: true,
      });
      copyCookies(c, headers);
      return reply(c, { url: response.url ?? "" });
    },
  )
  .openapi(act("/auth/google/link", "Add Google sign-in to this account", contracts.redirectSchema, requireRecentCheck), async (c) => {
    return reply(c, await linkGoogle(c, "/security"));
  })
  .openapi(post("/auth/google/confirm", "Confirm it is you with Google", contracts.returnToSchema, contracts.redirectSchema, requireSession), async (c) => {
    const session = c.get("session");
    await service.mustConfirmWithGoogle(c.env.DB, session);
    return reply(c, await linkGoogle(c, c.req.valid("json").returnTo, { confirmSession: session.id }));
  })
  .openapi(act("/auth/google/unlink", "Remove Google sign-in", doneSchema, requireRecentCheck), async (c) => {
    await service.unlinkGoogle(c.env, auditContext(c), c.get("session"));
    return reply(c, done);
  });

// The address registered with Google. Better Auth checks state, nonce and PKCE here.
accounts.get("/auth/callback/google", (c) => {
  requireGoogle(c);
  return getAuth(c, { google: true }).handler(c.req.raw);
});

const twoFactor = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(act("/auth/mfa/enroll", "Start 2FA setup", contracts.enrollmentSchema, requireRecentCheck), async (c) =>
    reply(c, await mfa.startEnrollment(c.env, c.get("session"))),
  )
  .openapi(post("/auth/mfa/confirm", "Turn on 2FA", contracts.totpCodeSchema, contracts.recoveryCodesSchema, requireRecentCheck), async (c) =>
    reply(c, { recoveryCodes: await mfa.confirmEnrollment(c.env, auditContext(c), c.get("session"), c.req.valid("json").code) }),
  )
  .openapi(post("/auth/mfa/verify", "Check an authenticator code", contracts.totpCodeSchema, doneSchema, requireSignIn), async (c) => {
    await mfa.verifyMfa(c.env, auditContext(c), c.get("session"), { totp: c.req.valid("json").code });
    return reply(c, done);
  })
  .openapi(post("/auth/mfa/recover", "Use a recovery code", contracts.recoveryCodeSchema, doneSchema, requireSignIn), async (c) => {
    await mfa.verifyMfa(c.env, auditContext(c), c.get("session"), { recoveryCode: c.req.valid("json").code });
    return reply(c, done);
  })
  .openapi(act("/auth/mfa/recovery-codes", "Replace the recovery codes", contracts.recoveryCodesSchema, requireRecentCheck), async (c) =>
    reply(c, { recoveryCodes: await mfa.replaceRecoveryCodes(c.env, auditContext(c), c.get("session")) }),
  )
  .openapi(act("/auth/mfa/disable", "Turn off 2FA", doneSchema, requireRecentCheck), async (c) => {
    await mfa.disableMfa(c.env, auditContext(c), c.get("session"));
    return reply(c, done);
  })
  .openapi(act("/auth/mfa/lost", "Ask support to reset lost 2FA", doneSchema, requireSignIn), async (c) => {
    await recovery.requestRecovery(c.env.DB, auditContext(c), c.get("session"));
    return reply(c, done);
  })
  .openapi(post("/auth/mfa/lost/stop", "Stop a 2FA reset", contracts.tokenSchema, doneSchema, limitByIp), async (c) => {
    await recovery.stopRecovery(c.env.DB, auditContext(c), c.req.valid("json").token);
    return reply(c, done);
  });

const email = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(post("/auth/email-change/request", "Ask to change the email", contracts.emailSchema, doneSchema, requireRecentCheck), async (c) => {
    await emailChange.requestEmailChange(c.env, auditContext(c), c.get("session"), c.req.valid("json").email);
    return reply(c, done);
  })
  .openapi(post("/auth/email-change/confirm", "Confirm the new address", contracts.tokenSchema, doneSchema, limitByIp), async (c) => {
    await emailChange.confirmEmailChange(c.env.DB, c.req.valid("json").token);
    return reply(c, done);
  })
  .openapi(post("/auth/email-change/cancel", "Cancel the change and sign out everywhere", contracts.tokenSchema, doneSchema, limitByIp), async (c) => {
    await emailChange.cancelEmailChange(c.env.DB, auditContext(c), c.req.valid("json").token);
    return reply(c, done);
  });

const profile = new OpenAPIHono<AppEnv>({ defaultHook })
  .openapi(
    createRoute({ method: "get", path: "/users/me", summary: "The signed-in user", middleware: requireSession, responses: responds(contracts.meSchema) }),
    async (c) => reply(c, await service.getMe(c.env, c.get("session"))),
  )
  .openapi(
    createRoute({ method: "get", path: "/users/me/sessions", summary: "Active sessions", middleware: requireSession, responses: responds(contracts.sessionListSchema) }),
    async (c) => reply(c, await service.listSessions(c.env, c.get("session"))),
  )
  .openapi(
    createRoute({
      method: "delete",
      path: "/users/me/sessions/{id}",
      summary: "End a session",
      middleware: requireSession,
      request: { params: z.object({ id: z.string().max(64) }) },
      responses: responds(doneSchema),
    }),
    async (c) => {
      await service.endSession(c.env, auditContext(c), c.get("session"), c.req.valid("param").id);
      return reply(c, done);
    },
  );

const NEEDS_EMAIL = ["/auth/register", "/auth/verify-email", "/auth/login", "/auth/password/*", "/auth/email-change/*"] as const;
export const authentication = new OpenAPIHono<AppEnv>();
for (const path of NEEDS_EMAIL) {
  authentication.use(path, async (c, next) => {
    if (!canEmail(c.env)) throw new AppError(404, "NOT_FOUND", "This site uses Google sign-in only.");
    await next();
  });
}
authentication.route("/", accounts).route("/", twoFactor).route("/", email).route("/", profile);
