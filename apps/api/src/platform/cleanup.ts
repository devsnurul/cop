const DAY = 24 * 60 * 60 * 1000;

/** Anyone can register an AI app, so one that nobody connected within an hour is not kept. The limit in 0014 uses the same hour. */
export const forgetUnusedApps = (db: D1Database) =>
  db.prepare("DELETE FROM oauth_clients WHERE created_at < ? AND client_id NOT IN (SELECT client_id FROM oauth_consents)").bind(Date.now() - DAY / 24);

export async function cleanUp(db: D1Database): Promise<void> {
  const now = Date.now();
  await db.batch([
    db.prepare("DELETE FROM login_attempts WHERE created_at < ?").bind(now - 90 * DAY),
    db.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM sign_in_codes WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM oauth_access_tokens WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM oauth_refresh_tokens WHERE expires_at < ?").bind(now),
    forgetUnusedApps(db),
    db.prepare("DELETE FROM verifications WHERE expires_at < ?").bind(now),
    db.prepare("DELETE FROM attempt_locks WHERE updated_at < ? AND COALESCE(locked_until, 0) < ?").bind(now - DAY, now),
    db.prepare("DELETE FROM notifications WHERE created_at < ?").bind(now - 180 * DAY),
    db.prepare("DELETE FROM message_deliveries WHERE created_at < ?").bind(now - 90 * DAY),
    db.prepare("DELETE FROM account_notices WHERE created_at < ?").bind(now - 180 * DAY),
    db.prepare("DELETE FROM idempotency_keys WHERE created_at < ?").bind(now - 30 * DAY),
    db.prepare("DELETE FROM integrity_checks WHERE checked_at < ?").bind(now - 90 * DAY),
    db.prepare("DELETE FROM outbox WHERE status = 'done' AND created_at < ?").bind(now - 30 * DAY),
  ]);
}
