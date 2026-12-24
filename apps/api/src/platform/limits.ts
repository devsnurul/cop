import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { AppEnv } from "../app";
import { AppError, errorBody } from "./errors";

export const limitBody = (maxSize: number) =>
  bodyLimit({ maxSize, onError: (c) => c.json(errorBody(String(c.get("requestId")), "BODY_TOO_LARGE", "The request is too large."), 413) });

/** One home or phone usually gets a whole /64 of IPv6 addresses and can change among them freely, so they count as one. */
export function addressKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [start = "", end] = ip.split("::");
  const groups = start ? start.split(":") : [];
  const last = end ? end.split(":") : [];
  if (end !== undefined) while (groups.length + last.length < 8) groups.push("0");
  return [...groups, ...last].slice(0, 4).join(":");
}

export const tooManyRequests = (wait = "a minute") => new AppError(429, "TOO_MANY_REQUESTS", `Too many requests. Wait ${wait} and try again.`);

/** Approximate, per location. The exact limits are the attempt counts in the database. `kind` counts something apart from sign-in. */
export async function limitAddress(c: Context<AppEnv>, kind = ""): Promise<void> {
  const ip = c.req.header("cf-connecting-ip");
  if (ip && !(await c.env.AUTH_LIMIT.limit({ key: kind + addressKey(ip) })).success) throw tooManyRequests();
}
