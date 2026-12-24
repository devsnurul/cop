import { mobileTokenSchema } from "@cop/contracts";
import { ApiFailure, type Api } from "./api";

export const REDIRECT = "space.jointventure.app://signed-in";

export type Phone = {
  origin: string;
  /** Random bytes from the phone's own generator, as base64url. */
  random: () => string;
  /** SHA-256 as base64url, without "=". */
  challenge: (verifier: string) => Promise<string>;
  /** Opens the phone's browser. The answer is the address it came back with, or null when the person closed it. */
  browse: (url: string, redirect: string) => Promise<string | null>;
  userAgent: string;
};

export const toBase64url = (base64: string) => base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

/** `recent` asks the website for a check from the last five minutes. */
export function signInAddress(origin: string, codeChallenge: string, state: string, recent: boolean) {
  const query = { redirectUri: REDIRECT, codeChallenge, state, ...(recent ? { recent: "1" } : {}) };
  return `${origin}/app-sign-in?${Object.entries(query).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** The code, only when the answer came to our address and carries our own state. */
export function readAnswer(address: string, state: string): string {
  const wrong = () => new ApiFailure("SIGN_IN_FAILED", "The sign-in did not finish. Please try again.");
  const [base, query = ""] = address.split("#")[0]!.split("?");
  if (base!.replace(/\/$/, "") !== REDIRECT) throw wrong();
  const values = new Map<string, string>();
  for (const part of query.split("&")) {
    const [name = "", value = ""] = part.split("=");
    if (values.has(name)) throw wrong();
    try {
      values.set(name, decodeURIComponent(value));
    } catch {
      throw wrong();
    }
  }
  const code = values.get("code");
  if (values.get("state") !== state || !code) throw wrong();
  return code;
}

/** Null when the person closed the browser. */
export async function signIn(api: Pick<Api, "direct">, phone: Phone, recent = false): Promise<string | null> {
  const [codeVerifier, state] = [phone.random(), phone.random()];
  const answer = await phone.browse(signInAddress(phone.origin, await phone.challenge(codeVerifier), state, recent), REDIRECT);
  if (answer === null) return null;
  const code = readAnswer(answer, state);
  const { token } = await api.direct("POST", "/auth/mobile/token", mobileTokenSchema, { token: null, headers: { "User-Agent": phone.userAgent } }, { code, codeVerifier, redirectUri: REDIRECT });
  return token;
}
