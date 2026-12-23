import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "../../app";
import type { AuditContext } from "../../platform/audit";
import { AppError } from "../../platform/errors";
import { createAuth, type Auth } from "./auth";

const RECENT_MS = 5 * 60 * 1000;

export type CurrentSession = {
  id: string;
  userId: string;
  email: string;
  name: string;
  mfaEnabled: boolean;
  /** The user has 2FA but has not completed it in this session. */
  mfaPending: boolean;
  /** Set after a manual recovery: only 2FA setup and sign-out work. */
  mfaSetupRequired: boolean;
  /** Last password or 2FA check. A user without 2FA also counts as verified at sign-in. */
  verifiedAt: number;
};

export const auditContext = (c: Context<AppEnv>): AuditContext => ({
  requestId: c.get("requestId"),
  ip: c.req.header("cf-connecting-ip") ?? null,
});

export function getAuth(c: Context<AppEnv>, google = false): Auth {
  return createAuth(c.env, { ...auditContext(c), google, waitUntil: (work) => c.executionCtx.waitUntil(work) });
}

export function copyCookies(c: Context<AppEnv>, headers: Headers): void {
  for (const cookie of headers.getSetCookie()) c.header("Set-Cookie", cookie, { append: true });
}

type Row = {
  mfa_setup_required: number;
  status: string;
  mfa_verified_at: number | null;
  verified_at: number | null;
  created_at: number;
  mfa_enabled: number;
};

async function loadSession(c: Context<AppEnv>): Promise<CurrentSession | null> {
  if (!c.req.header("cookie")) return null;
  const { headers, response } = await getAuth(c).api.getSession({ headers: c.req.raw.headers, returnHeaders: true });
  copyCookies(c, headers);
  if (!response) return null;

  const row = await c.env.DB.prepare(
    `SELECT u.status, u.mfa_setup_required, s.mfa_verified_at, s.verified_at, s.created_at,
            EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL) AS mfa_enabled
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
  )
    .bind(response.session.id)
    .first<Row>();
  if (row?.status !== "active") return null;

  const mfaEnabled = row.mfa_enabled === 1;
  return {
    id: response.session.id,
    userId: response.user.id,
    email: response.user.email,
    name: response.user.name,
    mfaEnabled,
    mfaPending: mfaEnabled && row.mfa_verified_at === null,
    mfaSetupRequired: !mfaEnabled && row.mfa_setup_required === 1,
    verifiedAt: row.verified_at ?? (mfaEnabled ? 0 : row.created_at),
  };
}

/** Accepts a session that still has to complete 2FA. Only for 2FA and sign-out endpoints. */
export const requireSignIn: MiddlewareHandler<AppEnv> = async (c, next) => {
  const session = await loadSession(c);
  if (!session) throw new AppError(401, "UNAUTHENTICATED", "Please sign in.");
  c.set("session", session);
  await next();
};

function mustHaveCompletedMfa(session: CurrentSession) {
  if (session.mfaPending) throw new AppError(403, "MFA_REQUIRED", "Enter your 2FA code to continue.");
}
export function mustBeRecent(session: CurrentSession) {
  if (Date.now() - session.verifiedAt > RECENT_MS) {
    throw new AppError(403, "STEP_UP_REQUIRED", "Confirm it is you to continue.");
  }
}

/** The normal check for every private endpoint. */
export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSignIn(c, async () => {
    const session = c.get("session");
    mustHaveCompletedMfa(session);
    if (session.mfaSetupRequired) throw new AppError(403, "MFA_SETUP_REQUIRED", "Turn on 2FA to continue.");
    await next();
  });
};

/** For 2FA setup, which must also work right after a manual recovery. */
export const requireMfaSetup: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSignIn(c, async () => {
    mustHaveCompletedMfa(c.get("session"));
    mustBeRecent(c.get("session"));
    await next();
  });
};

/** Also needs a password or 2FA check from the last five minutes. */
export const requireRecentCheck: MiddlewareHandler<AppEnv> = async (c, next) => {
  await requireSession(c, async () => {
    mustBeRecent(c.get("session"));
    await next();
  });
};
