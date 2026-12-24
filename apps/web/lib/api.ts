import { apiErrorSchema, healthResponseSchema, pageMetaSchema, type HealthResponse } from "@cop/contracts";
import { preload } from "react-dom";
import { z, type ZodType } from "zod";

/** A failed health check answers 503 with the same body, so both statuses are read. */
export async function fetchHealth(): Promise<HealthResponse["data"]> {
  const res = await fetch("/api/v1/health");
  if (res.status !== 200 && res.status !== 503) throw new Error(`API answered ${res.status}`);
  return healthResponseSchema.parse(await res.json()).data;
}

export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

/** Commands whose result is unknown. Sending one again uses the same key, so the API never acts on it twice. */
const unanswered = new Map<string, string>();

const UNREACHABLE = "The server can't be reached. Check your connection and try again.";

type Method = "GET" | "POST" | "PUT" | "DELETE";

async function request(method: Method, path: string, body?: unknown): Promise<unknown> {
  const command = method === "POST" && !(body instanceof FormData) ? `${path} ${JSON.stringify(body)}` : null;
  const key = command === null ? null : (unanswered.get(command) ?? crypto.randomUUID());
  if (command !== null && key !== null) unanswered.set(command, key);
  let json: unknown;
  let ok: boolean;
  try {
    const res = await fetch(`/api/v1${path}`, {
      method,
      ...(body === undefined
        ? {}
        : body instanceof FormData
          ? { body }
          : { body: JSON.stringify(body) }),
      headers: {
        ...(body === undefined || body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...(key === null ? {} : { "Idempotency-Key": key }),
      },
    });
    ok = res.ok;
    json = await res.json();
    if (command !== null && res.status < 500) unanswered.delete(command);
  } catch {
    throw new ApiFailure("UNREACHABLE", UNREACHABLE);
  }
  if (ok) return json;
  const failure = apiErrorSchema.safeParse(json);
  if (!failure.success) throw new ApiFailure("UNREACHABLE", UNREACHABLE);
  const { code, message, fields } = failure.data.error;
  throw new ApiFailure(code, message, fields);
}

/**
 * Puts a request in the built page, so the browser sends it while the scripts still load. The same request made later from code uses that answer.
 * For a component that always needs it. It does nothing in the browser.
 */
export function askEarly(...paths: string[]) {
  if (typeof window === "undefined") for (const path of paths) preload(`/api/v1${path}`, { as: "fetch", crossOrigin: "anonymous" });
}

export async function callApi<T extends ZodType>(method: Method, path: string, schema: T, body?: unknown): Promise<z.output<T>> {
  return schema.parse(z.object({ data: z.unknown() }).parse(await request(method, path, body)).data);
}

/** One page of a list. Send `nextCursor` back for the next one. */
export async function callPage<T extends ZodType>(path: string, item: T, cursor: string | null): Promise<{ items: z.output<T>[]; nextCursor: string | null }> {
  const json = await request("GET", cursor === null ? path : `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`);
  const { data, meta } = z.object({ data: z.array(item), meta: pageMetaSchema }).parse(json);
  return { items: data, nextCursor: meta.nextCursor };
}

/** A full page load, so nothing cached for one user is left for the next. */
export const openPage = (path: string) => window.location.assign(path);

export const codeOf = (error: unknown) => (error instanceof ApiFailure ? error.code : undefined);
/** Tries again after a lost connection, but not after an answer such as "not found". */
export const retry = (count: number, error: Error) => codeOf(error) === "UNREACHABLE" && count < 2;
export const messageOf = (error: unknown) =>
  error instanceof ApiFailure ? error.message : "Something went wrong. Please try again.";

/** Saves a file from the API. A failure is read like any other, so it can ask for a recent check. */
export async function downloadFile(path: string, fileName: string): Promise<void> {
  const res = await fetch(`/api/v1${path}`).catch(() => null);
  if (!res) throw new ApiFailure("UNREACHABLE", UNREACHABLE);
  if (!res.ok) {
    const failure = apiErrorSchema.safeParse(await res.json().catch(() => null));
    throw failure.success ? new ApiFailure(failure.data.error.code, failure.data.error.message) : new ApiFailure("UNREACHABLE", UNREACHABLE);
  }
  const url = URL.createObjectURL(await res.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}
