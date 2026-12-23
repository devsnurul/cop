const FREE_ATTEMPTS = 5;
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

export type LockPolicy = { baseMs: number; maxMs: number };

/**
 * Counts an attempt before it is checked, so parallel guesses cannot pass the limit.
 * From the fifth attempt on, the key locks and each lock is twice as long as the last.
 * Call `clearAttempts` when the attempt succeeds.
 */
export async function takeAttempt(
  db: D1Database,
  key: string,
  policy: LockPolicy,
): Promise<{ allowed: boolean; locksIfWrong: boolean }> {
  const count = "(CASE WHEN updated_at < ?2 - ?5 THEN 1 ELSE failed_count + 1 END)";
  const row = await db
    .prepare(
      `INSERT INTO attempt_locks (key, failed_count, locked_until, updated_at) VALUES (?1, 1, NULL, ?2)
       ON CONFLICT (key) DO UPDATE SET
         failed_count = ${count},
         locked_until = CASE WHEN ${count} >= ?6 THEN ?2 + min(?3 * (1 << min(${count} - ?6, 20)), ?4) END,
         updated_at = ?2
       WHERE locked_until IS NULL OR locked_until <= ?2
       RETURNING locked_until`,
    )
    .bind(key, Date.now(), policy.baseMs, policy.maxMs, FORGET_AFTER_MS, FREE_ATTEMPTS)
    .first<{ locked_until: number | null }>();
  return { allowed: row !== null, locksIfWrong: row?.locked_until != null };
}

export async function clearAttempts(db: D1Database, key: string): Promise<void> {
  await db.prepare("DELETE FROM attempt_locks WHERE key = ?").bind(key).run();
}
