import type { DBAdapter } from "better-auth";
import { sha256 } from "../../platform/crypto";

type Row = Record<string, unknown>;
type Where = { field: string; value: unknown };
type Args = { model: string; where?: Where[]; data?: Row; update?: Row; set?: Row };
type Operation = (args: Args) => Promise<unknown>;

const OPERATIONS = [
  "create", "findOne", "findMany", "count", "update", "updateMany", "delete", "deleteMany", "consumeOne", "incrementOne",
] as const;

/**
 * Better Auth stores session tokens as they are. This stores only their hash, so a copy of the
 * database cannot be used to sign in. The caller still gets back the token it supplied.
 */
export function hashSessionTokens(adapter: DBAdapter): DBAdapter {
  const wrapped = { ...adapter } as unknown as Record<string, unknown>;

  for (const name of OPERATIONS) {
    const original = (adapter as unknown as Record<string, Operation>)[name]!.bind(adapter);
    wrapped[name] = async (args: Args) => {
      if (args.model !== "session") return original(args);

      const tokens = new Map<unknown, string>();
      const hash = async (value: unknown) => {
        if (typeof value !== "string") return value;
        const hashed = await sha256(value);
        tokens.set(hashed, value);
        return hashed;
      };
      const hashRow = async (row: Row | undefined) =>
        row && "token" in row ? { ...row, token: await hash(row.token) } : row;
      const restore = (row: unknown): unknown => {
        if (row === null || typeof row !== "object") return row;
        const token = tokens.get((row as Row).token);
        return token === undefined ? row : { ...row, token };
      };

      const next: Args = { ...args };
      if (args.where) {
        next.where = await Promise.all(
          args.where.map(async (w) =>
            w.field === "token"
              ? { ...w, value: Array.isArray(w.value) ? await Promise.all(w.value.map(hash)) : await hash(w.value) }
              : w,
          ),
        );
      }
      for (const key of ["data", "update", "set"] as const) {
        const row = await hashRow(args[key]);
        if (row) next[key] = row;
      }
      const result = await original(next);
      return Array.isArray(result) ? result.map(restore) : restore(result);
    };
  }

  // D1 has no interactive transactions. Better Auth's fallback would hand out the unwrapped adapter.
  wrapped.transaction = (run: (trx: unknown) => Promise<unknown>) => run(wrapped);
  return wrapped as unknown as DBAdapter;
}
