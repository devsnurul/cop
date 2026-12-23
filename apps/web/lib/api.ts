import { apiErrorSchema, healthResponseSchema, type HealthResponse } from "@cop/contracts";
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

const UNREACHABLE = "The server can't be reached. Check your connection and try again.";

export async function callApi<T extends ZodType>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.output<T>> {
  let json: unknown;
  let ok: boolean;
  try {
    const res = await fetch(`/api/v1${path}`, {
      method,
      ...(body === undefined
        ? {}
        : body instanceof FormData
          ? { body }
          : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });
    ok = res.ok;
    json = await res.json();
  } catch {
    throw new ApiFailure("UNREACHABLE", UNREACHABLE);
  }
  if (ok) return schema.parse(z.object({ data: z.unknown() }).parse(json).data);
  const failure = apiErrorSchema.safeParse(json);
  if (!failure.success) throw new ApiFailure("UNREACHABLE", UNREACHABLE);
  const { code, message, fields } = failure.data.error;
  throw new ApiFailure(code, message, fields);
}

/** A full page load, so nothing cached for one user is left for the next. */
export const openPage = (path: string) => window.location.assign(path);

export const codeOf = (error: unknown) => (error instanceof ApiFailure ? error.code : undefined);
export const messageOf = (error: unknown) =>
  error instanceof ApiFailure ? error.message : "Something went wrong. Please try again.";
