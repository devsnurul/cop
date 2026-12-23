import type { ApiError } from "@cop/contracts";

/** An error whose code and message are safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string[]> = {},
  ) {
    super(message);
  }
}

export function errorBody(
  requestId: string,
  code: string,
  message: string,
  fields: Record<string, string[]> = {},
): ApiError {
  return { error: { code, message, fields }, meta: { requestId } };
}
