import { outboxInsert } from "../../platform/outbox";
import { notify } from "../notifications/service";

export const EVENT_TOPIC = "event.changed";
type Payload = { orgId: string; eventId: string; cancelled: boolean };
export const eventChangedInsert = (db: D1Database, payload: Payload) => outboxInsert(db, EVENT_TOPIC, payload);

/** Queue job. Tells the players of the team, or everyone when the event has no team. Only people with an account can be told. */
export async function notifyEvent(env: Pick<Env, "DB" | "APP_URL" | "EMAIL_FROM">, { orgId, eventId, cancelled }: Payload, messageId: string): Promise<void> {
  // An event that was moved and then cancelled only gives the second notice.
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
