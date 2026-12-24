import type { mobileAuthorizeSchema, mobileTokenRequestSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { randomToken, sha256, toBase64url } from "../../platform/crypto";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Auth } from "../authentication/auth";
import { mustBeRecent, type CurrentSession } from "../authentication/session";
import { SIGNED_IN } from "./service";

const CODE_MS = 2 * 60 * 1000;

/** The exact addresses in MOBILE_REDIRECT_URIS, separated by spaces or commas. None are set until there is an app. */
function mustBeOurApp(env: Env, redirectUri: string) {
  const allowed = env.MOBILE_REDIRECT_URIS.split(/[\s,]+/).filter(Boolean);
  if (allowed.length === 0) throw new AppError(404, "NOT_FOUND", "Sign-in for the mobile app is not set up.");
  if (!allowed.includes(redirectUri)) throw new AppError(400, "REDIRECT_NOT_ALLOWED", "This app address is not on the list of allowed addresses.");
}

/** In the browser, where the person has already signed in and completed 2FA. */
export async function createCode(env: Env, session: CurrentSession, input: z.output<typeof mobileAuthorizeSchema>) {
  mustBeOurApp(env, input.redirectUri);
  if (input.recent) mustBeRecent(session);
  const code = randomToken();
  await env.DB.prepare("INSERT INTO sign_in_codes (code_hash, session_id, redirect_uri, code_challenge, expires_at) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(code), session.id, input.redirectUri, input.codeChallenge, Date.now() + CODE_MS)
    .run();
  const url = new URL(input.redirectUri);
  url.searchParams.set("code", code);
  url.searchParams.set("state", input.state);
  return { url: url.href };
}

/** In the app. Any mistake uses up the code, so nobody can try again with a stolen one. */
export async function exchangeCode(env: Env, ctx: AuditContext, auth: Auth, userAgent: string, input: z.output<typeof mobileTokenRequestSchema>) {
  mustBeOurApp(env, input.redirectUri);
  const { DB: db } = env;
  const invalid = () => new AppError(400, "INVALID_CODE", "This sign-in code has expired or was already used. Start again.");
  const code = await db
    .prepare("DELETE FROM sign_in_codes WHERE code_hash = ? RETURNING session_id, redirect_uri, code_challenge, expires_at")
    .bind(await sha256(input.code))
    .first<{ session_id: string; redirect_uri: string; code_challenge: string; expires_at: number }>();
  if (!code || code.expires_at <= Date.now() || code.redirect_uri !== input.redirectUri || code.code_challenge !== toBase64url(await sha256(input.codeVerifier))) throw invalid();

  // The browser's own session decides what the app gets: 2FA and the recent check are carried over with their real times.
  const from = await db
    .prepare(
      `SELECT s.user_id, s.mfa_verified_at, s.verified_at, s.created_at,
              EXISTS (SELECT 1 FROM totp_credentials t WHERE t.user_id = s.user_id AND t.confirmed_at IS NOT NULL) AS mfa_enabled
       FROM sessions s JOIN users u ON u.id = s.user_id AND u.status = 'active' WHERE s.id = ? AND s.expires_at > ?`,
    )
    .bind(code.session_id, Date.now())
    .first<{ user_id: string; mfa_verified_at: number | null; verified_at: number | null; created_at: number; mfa_enabled: number }>();
  if (!from) throw invalid();
  const { internalAdapter } = await auth.$context;
  const session = await internalAdapter.createSession(from.user_id, false, { ipAddress: ctx.ip ?? "", userAgent: `Mobile app: ${userAgent}`.slice(0, 300) });
  const saved = await runGuarded(db, [
    guard(db, SIGNED_IN, code.session_id, from.user_id),
    db
      .prepare("UPDATE sessions SET mfa_verified_at = ?, verified_at = ? WHERE id = ?")
      .bind(from.mfa_verified_at, from.verified_at ?? (from.mfa_enabled ? null : from.created_at), session.id),
    auditInsert(db, ctx, { action: "auth.mobile_signed_in", actorId: from.user_id, resourceType: "session", resourceId: session.id }),
  ]);
  if (!saved) {
    // The library saved the session by itself, perhaps just after a recovery ended the others.
    await db.prepare("DELETE FROM sessions WHERE id = ?").bind(session.id).run();
    throw invalid();
  }
  return { token: session.token, expiresAt: session.expiresAt.toISOString() };
}
