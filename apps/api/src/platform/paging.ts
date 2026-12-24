/**
 * Pages for lists sorted by `created_at DESC, id DESC`. Ask for one row more than `limit`, with
 * `(created_at, id) < (?, ?)` bound to `pageStart`.
 */
export function pageStart(cursor: string | undefined): [number, string] {
  if (!cursor) return [Number.MAX_SAFE_INTEGER, ""];
  const [at = "", id = ""] = cursor.split(".");
  return [Number(at), id];
}

export function toPage<T extends { id: string; created_at: number }>(rows: T[], limit: number) {
  const items = rows.slice(0, limit);
  const last = rows.length > limit ? items.at(-1) : undefined;
  return { items, nextCursor: last ? `${last.created_at}.${last.id}` : null };
}
