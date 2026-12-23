/** Stops the whole batch unless `condition` is still true when it runs. Pair with `clearGuards`. */
export const guard = (db: D1Database, condition: string, ...values: unknown[]) =>
  db.prepare(`INSERT INTO guard (ok) SELECT ${condition}`).bind(...values);
export const clearGuards = (db: D1Database) => db.prepare("DELETE FROM guard");

/** Runs a guarded batch. Returns false if a guard stopped it. */
export async function runGuarded(db: D1Database, statements: D1PreparedStatement[]): Promise<boolean> {
  try {
    await db.batch([...statements, clearGuards(db)]);
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("guard_ok")) return false;
    throw error;
  }
}
