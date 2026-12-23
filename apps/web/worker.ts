// @ts-ignore: this file exists only after "opennextjs-cloudflare build"
import next from "./.open-next/worker.js";

type WebEnv = { API: { fetch(request: Request): Promise<Response> } };
type Handler = { fetch(request: Request, env: WebEnv, ctx: unknown): Promise<Response> };

const contentSecurityPolicy = (nonce: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

const worker: Handler = {
  // The API shares this hostname, so session cookies are first-party and no CORS is needed.
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/api/")) return env.API.fetch(request);

    // Next.js reads the nonce from this request header and puts it on its own scripts.
    const policy = contentSecurityPolicy(btoa(crypto.randomUUID()));
    const headers = new Headers(request.headers);
    headers.set("Content-Security-Policy", policy);
    const response = await (next as Handler).fetch(new Request(request, { headers }), env, ctx);
    const result = new Response(response.body, response);
    result.headers.set("Content-Security-Policy", policy);
    return result;
  },
};

export default worker;
