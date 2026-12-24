import { OpenAPIHono } from "@hono/zod-openapi";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { requestId, type RequestIdVariables } from "hono/request-id";
import { secureHeaders } from "hono/secure-headers";
import { MAX_FILE_BYTES } from "@cop/contracts";
import { health } from "./health";
import type { Access } from "./modules/authorization/access";
import { authorization } from "./modules/authorization/routes";
import { membership } from "./modules/membership/routes";
import { organizations } from "./modules/organizations/routes";
import { approvals } from "./modules/approvals/routes";
import { documents } from "./modules/documents/routes";
import { shareholders } from "./modules/shareholders/routes";
import { authentication } from "./modules/authentication/routes";
import type { CurrentSession } from "./modules/authentication/session";
import { platformAdministration } from "./modules/platform-administration/routes";
import { accounting } from "./modules/accounting/routes";
import { capital } from "./modules/capital/routes";
import { notificationRoutes } from "./modules/notifications/routes";
import { reporting } from "./modules/reporting/routes";
import { ownership } from "./modules/ownership/routes";
import { AppError, brokenRule, errorBody } from "./platform/errors";
import { errorFields, log } from "./platform/log";
import { defaultHook } from "./platform/validation";

export type AppEnv = { Bindings: Env; Variables: RequestIdVariables & { session: CurrentSession; access: Access } };

const MAX_JSON_BYTES = 1024 * 1024;

export function createApp() {
  const app = new OpenAPIHono<AppEnv>({ defaultHook });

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
  const limit = (maxSize: number) =>
    bodyLimit({ maxSize, onError: (c) => c.json(errorBody(String(c.get("requestId")), "BODY_TOO_LARGE", "The request is too large."), 413) });
  const [json, upload] = [limit(MAX_JSON_BYTES), limit(MAX_FILE_BYTES + MAX_JSON_BYTES)];
  const isUpload = (type: string | undefined) => type?.startsWith("multipart/form-data") ?? false;
  app.use((c, next) => (isUpload(c.req.header("content-type")) ? upload : json)(c, next));

  // Browsers send Origin on every state-changing request, so a missing one is refused too.
  app.use(async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && c.req.header("origin") !== c.env.APP_URL) {
      throw new AppError(403, "ORIGIN_NOT_ALLOWED", "This request did not come from the Joint Venture website.");
    }
    await next();
  });

  app.notFound((c) => c.json(errorBody(c.get("requestId"), "NOT_FOUND", "Not found."), 404));

  app.onError((thrown, c) => {
    const id = c.get("requestId");
    const error = brokenRule(thrown) ?? thrown;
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
  app.route("/api/v1", authentication);
  app.route("/api/v1", authorization);
  app.route("/api/v1", approvals);
  app.route("/api/v1", organizations);
  app.route("/api/v1", membership);
  app.route("/api/v1", shareholders);
  app.route("/api/v1", documents);
  app.route("/api/v1", accounting);
  app.route("/api/v1", ownership);
  app.route("/api/v1", capital);
  app.route("/api/v1", reporting);
  app.route("/api/v1", notificationRoutes);
  app.route("/api/v1", platformAdministration);
  app.doc31("/api/v1/openapi.json", { openapi: "3.1.0", info: { title: "Joint Venture API", version: "1" } });
  return app;
}
