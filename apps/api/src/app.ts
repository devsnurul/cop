import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { requestId, type RequestIdVariables } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { health } from "./health";
import { AppError, errorBody } from "./platform/errors";
import { errorFields, log } from "./platform/log";

export type AppEnv = { Bindings: Env; Variables: RequestIdVariables };

const MAX_JSON_BYTES = 1024 * 1024;

export function createApp() {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (result.success) return;
      const fields: Record<string, string[]> = {};
      for (const issue of result.error.issues) (fields[issue.path.join(".")] ??= []).push(issue.message);
      return c.json(errorBody(c.get("requestId"), "INVALID_INPUT", "Some fields are not valid.", fields), 400);
    },
  });

  // Hono replaces a caller's ID if it is longer than 64 characters or has unusual characters.
  app.use(requestId({ limitLength: 64 }));
  app.use(secureHeaders());
  app.use(async (c, next) => {
    const start = Date.now();
    await next();
    c.header("Cache-Control", "no-store");
    log("info", "request", {
      requestId: c.get("requestId"),
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      ms: Date.now() - start,
    });
  });
  app.use(
    bodyLimit({
      maxSize: MAX_JSON_BYTES,
      onError: (c) => c.json(errorBody(c.get("requestId"), "BODY_TOO_LARGE", "The request is too large."), 413),
    }),
  );

  app.notFound((c) => c.json(errorBody(c.get("requestId"), "NOT_FOUND", "Not found."), 404));

  app.onError((error, c) => {
    const id = c.get("requestId");
    if (error instanceof AppError) {
      return c.json(errorBody(id, error.code, error.message, error.fields), error.status);
    }
    if (error instanceof HTTPException && error.status < 500) {
      return c.json(errorBody(id, "INVALID_REQUEST", "The request could not be read."), error.status);
    }
    log("error", "unhandled", { requestId: id, ...errorFields(error) });
    return c.json(errorBody(id, "INTERNAL_ERROR", "Something went wrong. Please try again."), 500);
  });

  app.route("/api/v1", health);
  app.doc31("/api/v1/openapi.json", { openapi: "3.1.0", info: { title: "CoP API", version: "1" } });
  return app;
}
