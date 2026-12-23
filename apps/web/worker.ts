// @ts-ignore: this file exists only after "opennextjs-cloudflare build"
import next from "./.open-next/worker.js";

type WebEnv = { API: { fetch(request: Request): Promise<Response> } };
type Handler = { fetch(request: Request, env: WebEnv, ctx: unknown): Promise<Response> };

const worker: Handler = {
  // The API shares this hostname, so session cookies are first-party and no CORS is needed.
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith("/api/")) return env.API.fetch(request);
    return (next as Handler).fetch(request, env, ctx);
  },
};

export default worker;
