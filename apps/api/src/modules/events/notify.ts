import { outboxInsert } from "../../platform/outbox";
import { notify } from "../notifications/service";

export const EVENT_TOPIC = "event.changed";
type Payload = { orgId: string; eventId: string; cancelled: boolean };
/** A new time waits a little, so several changes in a row give one notice. A cancelled event is told at once. */
const SETTLE_MS = 5 * 60_000;
export const eventChangedInsert = (db: D1Database, payload: Payload) => outboxInsert(db, EVENT_TOPIC, payload, payload.cancelled ? 0 : SETTLE_MS);

/** Queue job. Tells the players of the team, or everyone when the event has no team. Only people with an account can be told. */
export async function notifyEvent(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, { orgId, eventId, cancelled }: Payload, messageId: string): Promise<void> {
  // Only the last change is told. Its own message is still waiting, so this one has nothing to say.
  const newer = await env.DB
    .prepare(
      `SELECT 1 FROM outbox WHERE status IN ('pending', 'sent') AND topic = ?1 AND payload_json ->> 'orgId' = ?2 AND payload_json ->> 'eventId' = ?3
         AND rowid > (SELECT rowid FROM outbox WHERE id = ?4) LIMIT 1`,
    )
    .bind(EVENT_TOPIC, orgId, eventId, messageId)
    .first();
  if (newer) return;
  // Also when the second message was handled first, a cancelled event gives no notice of a new time.
  const { results } = await env.DB
    .prepare(
      `SELECT e.title, m.user_id FROM events e JOIN people p ON p.org_id = e.org_id AND p.status = 'active' JOIN memberships m ON m.org_id = p.org_id AND m.id = p.membership_id
       WHERE e.org_id = ?1 AND e.id = ?2 AND (e.cancelled_at IS NOT NULL) = ?3
         AND (e.team_id IS NULL OR EXISTS (SELECT 1 FROM team_players t WHERE t.org_id = e.org_id AND t.team_id = e.team_id AND t.person_id = p.id))`,
    )
    .bind(orgId, eventId, Number(cancelled))
    .all<{ title: string; user_id: string }>();
  const title = `${cancelled ? "Cancelled" : "New time"}: ${results[0]?.title ?? ""}`;
  // D1 limits how much one batch holds.
  for (let i = 0; i < results.length; i += 100) {
    await notify(env, { messageId, orgId, kind: "announcement", title, path: `/organizations/${orgId}/events` }, results.slice(i, i + 100).map((r) => r.user_id));
  }
}
