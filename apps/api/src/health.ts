import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { healthResponseSchema } from "@cop/contracts";
import type { AppEnv } from "./app";
import { errorFields, log } from "./platform/log";

async function check(name: string, probe: () => Promise<unknown>): Promise<"ok" | "failed"> {
  try {
    await probe();
    return "ok";
  } catch (error) {
    log("error", "health.failed", { check: name, ...errorFields(error) });
    return "failed";
  }
}

const body = { content: { "application/json": { schema: healthResponseSchema } } };

const route = createRoute({
  method: "get",
  path: "/health",
  summary: "Service status",
  responses: {
    200: { description: "All checks passed", ...body },
    503: { description: "At least one check failed", ...body },
  },
});

export const health = new OpenAPIHono<AppEnv>().openapi(route, async (c) => {
  const [database, storage] = await Promise.all([
    // Reads a real table, so a missing migration also counts as a failure.
    check("database", () => c.env.DB.prepare("SELECT 1 FROM outbox LIMIT 1").run()),
    check("storage", () => c.env.DOCUMENTS.head("health")),
  ]);
  const status = database === "ok" && storage === "ok" ? "ok" : "failed";
  return c.json(
    { data: { status, checks: { database, storage } }, meta: { requestId: c.get("requestId") } },
    status === "ok" ? 200 : 503,
  );
});
