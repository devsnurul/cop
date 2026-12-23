import type { Hook } from "@hono/zod-openapi";
import type { AppEnv } from "../app";
import { errorBody } from "./errors";

/** Sub-routers do not inherit the app's hook, so each one is created with this. */
export const defaultHook: Hook<unknown, AppEnv, string, unknown> = (result, c) => {
  if (result.success) return;
  const fields: Record<string, string[]> = {};
  for (const issue of result.error.issues) (fields[issue.path.join(".")] ??= []).push(issue.message);
  return c.json(errorBody(c.get("requestId"), "INVALID_INPUT", "Some fields are not valid.", fields), 400);
};
