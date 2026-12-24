import { parsePhone } from "@cop/contracts";
import { activeServices, messagesInsert } from "./deliver";

type News = { messageId: string; orgId: string; title: string; text: string; announcementId?: string | undefined; teamId?: string | null };
/**
 * Queues an email and SMS for people in the register who have no account here, if the organization turned that on. The others get a notice.
 * A family that gave one number or address for several children gets one message.
 */
export async function messageRegister(db: D1Database, { messageId, orgId, title, text, announcementId, teamId = null }: News): Promise<void> {
  const services = (await activeServices(db, orgId)).filter((s) => s.register);
  if (services.length === 0) return;
  const { results } = await db
    .prepare(
      `SELECT p.id, p.phone, p.email FROM people p WHERE p.org_id = ?1 AND p.status = 'active' AND p.no_messages = 0
         AND (?2 IS NULL OR EXISTS (SELECT 1 FROM team_players t WHERE t.org_id = p.org_id AND t.team_id = ?2 AND t.person_id = p.id))
         AND NOT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id AND u.status = 'active' WHERE m.org_id = p.org_id AND m.id = p.membership_id AND m.status = 'active')
       ORDER BY p.name, p.id`,
    )
    .bind(orgId, teamId)
    .all<{ id: string; phone: string; email: string }>();
  for (const { channel, room } of services) {
    const byAddress = new Map<string, string>();
    for (const p of results) {
      const address = channel === "sms" ? parsePhone(p.phone) : p.email.toLowerCase();
      if (address && !byAddress.has(address)) byAddress.set(address, p.id);
    }
    const chosen = [...byAddress.values()].slice(0, room);
    if (chosen.length > 0) await messagesInsert(db, chosen.map((personId) => ({ id: `${messageId}:${personId}:${channel}`, orgId, channel, personId, title, text, announcementId, attempt: 1 }))).run();
  }
}
