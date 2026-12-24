import type { Context } from "hono";
import type { AppEnv } from "../app";
import { sha256 } from "./crypto";
import { AppError } from "./errors";
import { runGuarded } from "./guard";

/** For the API document. `once` checks it. */
export const IDEMPOTENCY_HEADER = {
  name: "Idempotency-Key", in: "header" as const, required: true, schema: { type: "string" as const, pattern: "^[\\w-]{16,64}$" },
  description: "A new random UUID for each new command. Send the same one when you repeat a command because its answer was lost, and it will not happen twice.",
};

/**
 * For commands with a financial effect. The browser sends an Idempotency-Key. The first use saves the answer in the
 * same batch as the effect, and a repeat gets that answer back without acting again.
 */
export async function once<T extends object>(
  c: Context<AppEnv>,
  input: unknown,
  work: () => Promise<{ statements: D1PreparedStatement[]; result: T }>,
): Promise<T> {
  const key = c.req.header("idempotency-key") ?? "";
  if (!/^[\w-]{16,64}$/.test(key)) throw new AppError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header.");
  const { DB: db } = c.env;
  const { orgId, userId } = c.get("access");
  const hash = await sha256(JSON.stringify([c.req.method, c.req.path, input]));
  const earlier = async (): Promise<T | null> => {
    const row = await db
      .prepare("SELECT request_hash, response_json FROM idempotency_keys WHERE org_id = ? AND actor_id = ? AND key = ?")
      .bind(orgId, userId, key)
      .first<{ request_hash: string; response_json: string }>();
    if (row && row.request_hash !== hash) throw new AppError(409, "KEY_REUSED", "An earlier version of this was already saved. Refresh and check before you try again.");
    return row ? (JSON.parse(row.response_json) as T) : null;
  };
  const before = await earlier();
  if (before) return before;
  const { statements, result } = await work();
  try {
    const saved = await runGuarded(db, [
      db
        .prepare("INSERT INTO idempotency_keys (org_id, actor_id, key, request_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(orgId, userId, key, hash, JSON.stringify(result), Date.now()),
      ...statements,
    ]);
    if (!saved) throw new AppError(409, "CHANGED", "This changed in the meantime. Refresh and try again.");
    return result;
  } catch (error) {
    // The same command arrived twice at the same moment, and the other one won.
    const winner = error instanceof Error && error.message.includes("idempotency_keys") ? await earlier() : null;
    if (winner) return winner;
    throw error;
  }
}
