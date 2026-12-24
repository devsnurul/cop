import { apiErrorSchema, pageMetaSchema } from "@cop/contracts";
import { z, type ZodType } from "zod";

export class ApiFailure extends Error {
  readonly code: string;
  readonly fields: Record<string, string[]>;
  constructor(code: string, message: string, fields: Record<string, string[]> = {}) {
    super(message);
    this.code = code;
    this.fields = fields;
  }
}

export const codeOf = (error: unknown) => (error instanceof ApiFailure ? error.code : undefined);
export const messageOf = (error: unknown) => (error instanceof ApiFailure ? error.message : "Something went wrong. Please try again.");
/** Tries again after a lost connection, but not after an answer such as "not found". */
export const retry = (count: number, error: Error) => codeOf(error) === "UNREACHABLE" && count < 2;

const unreachable = () => new ApiFailure("UNREACHABLE", "The server can't be reached. Check your connection and try again.");
const TIMEOUT_MS = 30_000;

const answer = z.object({ data: z.unknown() });
/** When this version of the app is older than the answer it got, it says so instead of guessing. */
const read = <T extends ZodType>(schema: T, json: unknown): z.output<T> => {
  const result = schema.safeParse(json);
  if (!result.success) throw new ApiFailure("NOT_READABLE", "This version of the app can't show this. Update the app, or open the website.");
  return result.data;
};

export type Method = "GET" | "POST" | "PUT" | "DELETE";
/** Both mean that a code or a new sign-in is needed before the same request can work. */
export type Check = "STEP_UP_REQUIRED" | "MFA_REQUIRED";
const isCheck = (code: string | undefined): code is Check => code === "STEP_UP_REQUIRED" || code === "MFA_REQUIRED";

type Deps = {
  origin: string;
  fetch: typeof fetch;
  newKey: () => string;
  getToken: () => string | null;
  /** This token gave way to a newer one of the same person, after a check. */
  isReplaced: (token: string) => boolean;
  /** The token does not work any more. */
  onRefused: (token: string) => void;
  /** Asks the person. It throws when they give up. */
  confirm: (check: Check) => Promise<void>;
};

export type Api = ReturnType<typeof createApi>;

export function createApi({ origin, fetch, newKey, getToken, isReplaced, onRefused, confirm }: Deps) {
  /** Commands whose result is unknown. Sending one again uses the same key, so the API never acts on it twice. */
  const unanswered = new Map<string, string>();
  /** Several requests can need the same check at the same moment. The person is asked once. */
  let asking: Promise<void> | null = null;

  /** `as` is another token than the current one, or none. Then a refusal says nothing about the current one. */
  async function send(method: Method, path: string, body: unknown, key: string | null, as?: { token: string | null; headers?: Record<string, string> }): Promise<unknown> {
    const token = as ? as.token : getToken();
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
    let res: Response;
    let json: unknown;
    try {
      res = await fetch(`${origin}/api/v1${path}`, {
        method,
        credentials: "omit",
        signal: stop.signal,
        headers: {
          Accept: "application/json",
          ...(token === null ? {} : { Authorization: `Bearer ${token}` }),
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(key === null ? {} : { "Idempotency-Key": key }),
          ...as?.headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      json = await res.json();
    } catch {
      throw unreachable();
    } finally {
      clearTimeout(timer);
    }
    if (res.ok) return json;
    const failure = apiErrorSchema.safeParse(json);
    // A page of a hotel's Wi-Fi, or of a proxy, is not an answer of the API.
    if (!failure.success) throw unreachable();
    const { code, message, fields } = failure.data.error;
    if (res.status === 401 && token !== null && !as) {
      // Never for a person who signed in here since: this may be the command of the one before.
      if (isReplaced(token) && ![null, token].includes(getToken())) return send(method, path, body, key);
      if (getToken() === token) onRefused(token);
    }
    // The result of a command is unknown after a server error, so it keeps its key.
    throw new ApiFailure(res.status >= 500 ? "SERVER_ERROR" : code, message, fields);
  }

  async function request(method: Method, path: string, body?: unknown): Promise<unknown> {
    const command = method === "POST" ? `${path} ${JSON.stringify(body)}` : null;
    const key = command === null ? null : (unanswered.get(command) ?? newKey());
    if (command !== null && key !== null) unanswered.set(command, key);
    const answered = () => {
      if (command !== null) unanswered.delete(command);
    };
    const attempt = async () => {
      try {
        const json = await send(method, path, body, key);
        answered();
        return json;
      } catch (error) {
        if (!["UNREACHABLE", "SERVER_ERROR"].includes(codeOf(error) ?? "")) answered();
        throw error;
      }
    };
    try {
      return await attempt();
    } catch (error) {
      const code = codeOf(error);
      if (!isCheck(code)) throw error;
      asking ??= confirm(code).finally(() => {
        asking = null;
      });
      await asking;
      if (command !== null && key !== null) unanswered.set(command, key);
      return attempt();
    }
  }

  return {
    async call<T extends ZodType>(method: Method, path: string, schema: T, body?: unknown): Promise<z.output<T>> {
      return read(schema, read(answer, await request(method, path, body)).data);
    },
    /** One page of a list. Send `nextCursor` back for the next one. */
    async page<T extends ZodType>(path: string, item: T, cursor: string | null): Promise<{ items: z.output<T>[]; nextCursor: string | null }> {
      const json = await request("GET", cursor === null ? path : `${path}${path.includes("?") ? "&" : "?"}cursor=${encodeURIComponent(cursor)}`);
      const { data, meta } = read(z.object({ data: z.array(item), meta: pageMetaSchema }), json);
      return { items: data, nextCursor: meta.nextCursor };
    },
    /** Sent once with this token, without asking for a check. For signing in, checks and signing out. */
    async direct<T extends ZodType>(method: Method, path: string, schema: T, as: { token: string | null; headers?: Record<string, string> }, body?: unknown): Promise<z.output<T>> {
      return read(schema, read(answer, await send(method, path, body, method === "GET" ? null : newKey(), as)).data);
    },
    /** For the next person who signs in. */
    forget: () => unanswered.clear(),
  };
}
