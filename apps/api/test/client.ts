import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { Secret, TOTP } from "otpauth";
import { createApp } from "../src/app";
import type { Email } from "../src/platform/email";

const app = createApp();
export const mails: Email[] = [];
/** What Cloudflare's limiter would say about API keys. It records what was counted. */
export const keyLimit = { success: true, keys: [] as string[] };
export const testEnv = {
  ...env,
  AUTH_SECRET: "test-secret-that-is-long-enough-for-the-library",
  TOTP_ENCRYPTION_KEYS: JSON.stringify({ 1: btoa("k".repeat(32)) }),
  MOBILE_REDIRECT_URIS: "",
  KEY_LIMIT: {
    limit: ({ key }: { key: string }) => {
      keyLimit.keys.push(key);
      return Promise.resolve({ success: keyLimit.success });
    },
  },
  GOOGLE_CLIENT_ID: "test-client",
  GOOGLE_CLIENT_SECRET: "test-client-secret",
  EMAIL: {
    send: (mail: Email) => {
      mails.push(mail);
      return Promise.resolve({ messageId: "test" });
    },
  },
} as unknown as Env;

export const PASSWORD = "correct horse battery";
export type Reply = { status: number; code?: string; data: Record<string, never> & { [key: string]: unknown }; headers: Headers; text: string };

/** One browser: it keeps its own cookies. */
export class Client {
  cookies = new Map<string, string>();

  async call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}, without: string[] = []): Promise<Reply> {
    const ctx = createExecutionContext();
    const sent = new Headers({
      origin: env.APP_URL,
      "idempotency-key": crypto.randomUUID(),
      ...(body === undefined || body instanceof FormData || body instanceof URLSearchParams ? {} : { "content-type": "application/json" }),
      ...(this.cookies.size ? { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
      ...headers,
    });
    for (const name of without) sent.delete(name);
    const response = await app.fetch(
      new Request(path.startsWith("http") ? path : `${env.APP_URL}/api/v1${path}`, {
        method,
        redirect: "manual",
        headers: sent,
        ...(body === undefined ? {} : { body: body instanceof FormData || body instanceof URLSearchParams ? body : JSON.stringify(body) }),
      }),
      testEnv,
      ctx,
    );
    await waitOnExecutionContext(ctx);
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = ""] = cookie.split(";");
      const at = pair.indexOf("=");
      if (/max-age=0/i.test(cookie)) this.cookies.delete(pair.slice(0, at));
      else this.cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    const json = (text.startsWith("{") ? JSON.parse(text) : {}) as { data?: Reply["data"]; error?: { code: string } };
    return {
      status: response.status,
      ...(json.error ? { code: json.error.code } : {}),
      data: json.data ?? {},
      headers: response.headers,
      text,
    };
  }
  get = (path: string) => this.call("GET", path);
  post = (path: string, body?: unknown) => this.call("POST", path, body);
  login = (email: string, password = PASSWORD) => this.post("/auth/login", { email, password });
}

/** An app or script: a token in the header, no cookies and no Origin. */
export const withToken = (token: string, client = new Client()) => ({
  call: (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => client.call(method, path, body, { authorization: `Bearer ${token}`, ...headers }, ["origin"]),
  get(path: string) { return this.call("GET", path); },
  post(path: string, body?: unknown) { return this.call("POST", path, body); },
});

export const newEmail = () => `${crypto.randomUUID()}@example.com`;
export const mailsTo = (email: string) => mails.filter((m) => m.to === email);
export function tokenFor(email: string): string {
  const match = /#token=(\S+)/.exec(mailsTo(email).at(-1)?.text ?? "");
  return decodeURIComponent(match?.[1] ?? "");
}

export async function register(email = newEmail()): Promise<string> {
  const client = new Client();
  await client.post("/auth/register", { name: "Test Person", email, password: PASSWORD });
  await client.post("/auth/verify-email", { token: tokenFor(email) });
  return email;
}

export async function signedIn(email?: string) {
  const address = email ?? (await register());
  const client = new Client();
  await client.login(address);
  return { client, email: address };
}

/** `steps` moves the code to another 30-second window. */
export const totpCode = (secret: string, steps = 0) =>
  new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp: Date.now() + steps * 30_000 });

export async function withMfa() {
  const user = await signedIn();
  const { data } = await user.client.post("/auth/mfa/enroll");
  const secret = String(data.secret);
  const confirm = () => user.client.post("/auth/mfa/confirm", { code: totpCode(secret, -1) });
  // The older code leaves the current one unused for the test. It expires if a window ends right here, so try once more.
  const first = await confirm();
  const confirmed = first.status === 200 ? first : await confirm();
  return { ...user, secret, recoveryCodes: confirmed.data.recoveryCodes as unknown as string[] };
}

export const all = async (sql: string, ...values: unknown[]) =>
  (await env.DB.prepare(sql).bind(...values).all<Record<string, unknown>>()).results;
