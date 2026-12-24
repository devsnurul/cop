import { parsePhone, type MessageChannel, type MessageProvider, type NotificationKind } from "@cop/contracts";
import { AppError } from "../../platform/errors";
import { decrypt } from "../../platform/crypto";
import { outboxInsert } from "../../platform/outbox";
import { send } from "./providers";

export const MESSAGE_TOPIC = "message.send";
/** Holds no address and no key. Both are read when it is sent. */
type Common = { id: string; orgId: string; channel: MessageChannel; title: string; attempt: number };
/** To a member with an account, who can sign in to read more. */
type ToMember = Common & { userId: string; path: string; kind?: NotificationKind; personId?: undefined };
/** To someone in the register without an account, so the message itself says everything. A long text is read from its announcement. */
type ToPerson = Common & { personId: string; text: string; announcementId?: string | undefined; userId?: undefined };
export type Message = ToMember | ToPerson;
type MessageEnv = Pick<Env, "DB" | "APP_URL" | "TOTP_ENCRYPTION_KEYS">;

const DAY = 24 * 60 * 60_000;
/** Waits before the second and third try. After that the message is given up. */
const WAIT = [5 * 60_000, 30 * 60_000];
export const secretContext = (orgId: string, channel: MessageChannel) => `message-service:${orgId}:${channel}`;

export async function activeServices(db: D1Database, orgId: string) {
  const { results } = await db
    .prepare(
      `SELECT channel, kinds_json, register, daily_limit - (SELECT COUNT(*) FROM message_deliveries d WHERE d.org_id = s.org_id AND d.channel = s.channel AND d.status <> 'skipped' AND d.created_at > ?2)
         - (SELECT COUNT(*) FROM outbox q WHERE q.status IN ('pending', 'sent') AND q.topic = ?3 AND q.payload_json ->> 'orgId' = s.org_id AND q.payload_json ->> 'channel' = s.channel) AS room
       FROM message_services s WHERE org_id = ?1 AND enabled = 1`,
    )
    .bind(orgId, Date.now() - DAY, MESSAGE_TOPIC)
    .all<{ channel: MessageChannel; kinds_json: string; register: number; room: number }>();
  return results.map((s) => ({ channel: s.channel, kinds: JSON.parse(s.kinds_json) as NotificationKind[], register: s.register === 1, room: Math.max(0, s.room) }));
}

/** One statement for all of them, because D1 limits how much a batch holds. */
export const messagesInsert = (db: D1Database, messages: Message[]) =>
  db
    .prepare("INSERT INTO outbox (id, topic, payload_json, available_at, created_at) SELECT value ->> 'id', ?1, value ->> 'payload', ?2, ?2 FROM json_each(?3)")
    .bind(MESSAGE_TOPIC, Date.now(), JSON.stringify(messages.map((m) => ({ id: crypto.randomUUID(), payload: JSON.stringify(m) }))));

const compact = (text: string, most: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > most ? `${line.slice(0, most - 3)}...` : line; // Three dots, because one "…" makes an SMS cost more.
};
/** One SMS in English letters. Bangla letters take more space, so there it is two. */
const smsLength = (text: string) => (/^[\x20-\x7e]*$/.test(text.replace(/\s+/g, " ")) ? 160 : 134);
function wordsToPerson(channel: MessageChannel, orgName: string, title: string, text: string) {
  const line = `${compact(orgName, 30)}: ${title}${text && `. ${text}`}`;
  if (channel === "sms") return { subject: "", text: compact(line, smsLength(line)) };
  return {
    subject: compact(`${title} (${orgName})`, 200),
    text: `${title}${text && `\n\n${text}`}\n\nYou get this because ${orgName} has your address in its member register. To stop these messages, ask them.`,
  };
}
function wordsToMember(channel: MessageChannel, orgName: string, { title, path }: Pick<ToMember, "title" | "path">, appUrl: string) {
  // Short, because an SMS over 160 letters, or 70 in Bangla, costs more than one.
  if (channel === "sms") return { subject: "", text: `${compact(orgName, 30)}: ${compact(title, 80)}. ${appUrl.replace(/^https?:\/\//, "")}` };
  return {
    subject: compact(`${title} (${orgName})`, 200),
    text: `${title}\n\nSign in to see it: ${appUrl}${path}\n\nYou get this as a member of ${orgName}. Choose what you get: ${appUrl}/notifications`,
  };
}

/**
 * Sends one message through the organization's own service. `evenIfOff` is for a test before it is turned on.
 * The row is written before sending, so a job that runs twice never sends twice. Returns what went wrong, or null.
 */
async function attempt(env: MessageEnv, message: Message, evenIfOff: boolean): Promise<string | null> {
  const { DB: db } = env;
  const { id, orgId, channel } = message;
  const service = "s.provider, s.sender, s.account, s.secret_ciphertext, s.daily_limit, o.name";
  const query = message.personId === undefined ? db
    .prepare(
      `SELECT ${service}, '' AS body, CASE s.channel WHEN 'email' THEN u.email ELSE p.phone END AS address
       FROM message_services s JOIN organizations o ON o.id = s.org_id AND o.status = 'active'
       JOIN memberships m ON m.org_id = s.org_id AND m.user_id = ?3 AND m.status = 'active' JOIN users u ON u.id = m.user_id AND u.status = 'active'
       LEFT JOIN user_phones p ON p.user_id = u.id WHERE s.org_id = ?1 AND s.channel = ?2 AND (s.enabled = 1 OR ?4)
         AND NOT (s.channel = 'email' AND EXISTS (SELECT 1 FROM notification_opt_outs x WHERE x.user_id = u.id AND x.kind = ?5))`,
    )
    .bind(orgId, channel, message.userId, Number(evenIfOff), message.kind ?? null)
    : db
    .prepare(
      `SELECT ${service}, (SELECT body FROM announcements a WHERE a.org_id = s.org_id AND a.id = ?4) AS body, CASE s.channel WHEN 'email' THEN p.email ELSE p.phone END AS address
       FROM message_services s JOIN organizations o ON o.id = s.org_id AND o.status = 'active' JOIN people p ON p.org_id = s.org_id AND p.id = ?3 AND p.status = 'active' AND p.no_messages = 0
       WHERE s.org_id = ?1 AND s.channel = ?2 AND s.enabled = 1 AND s.register = 1`,
    )
    .bind(orgId, channel, message.personId, message.announcementId ?? null);
  const row = await query.first<{ provider: MessageProvider; sender: string; account: string; secret_ciphertext: string; daily_limit: number; name: string; body: string | null; address: string | null }>();
  // What a club typed in its register can be in any form.
  const address = channel === "sms" ? parsePhone(row?.address ?? "") : row?.address;
  if (!row || !address) {
    await db.prepare("UPDATE message_deliveries SET status = 'failed' WHERE id = ? AND status = 'retry'").bind(id).run();
    return row ? "Add your mobile number under Notifications first." : "This service is not set up.";
  }

  const now = Date.now();
  const values = [id, orgId, channel, message.userId ?? null, message.title, now, message.personId ?? null] as const;
  const [claimed] = await db.batch([
    db
      .prepare(
        `INSERT INTO message_deliveries (id, org_id, channel, user_id, title, status, created_at, person_id) SELECT ?1, ?2, ?3, ?4, ?5, 'sending', ?6, ?7
         WHERE (SELECT COUNT(*) FROM message_deliveries WHERE org_id = ?2 AND channel = ?3 AND created_at > ?8 AND status <> 'skipped' AND id <> ?1) < ?9
         ON CONFLICT (id) DO UPDATE SET status = 'sending' WHERE status = 'retry'`,
      )
      .bind(...values, now - DAY, row.daily_limit),
    // Adds nothing when the statement above did.
    db
      .prepare(
        `INSERT INTO message_deliveries (id, org_id, channel, user_id, title, status, error, created_at, person_id) VALUES (?1, ?2, ?3, ?4, ?5, 'skipped', 'The daily limit was reached.', ?6, ?7)
         ON CONFLICT (id) DO UPDATE SET status = 'skipped', error = excluded.error WHERE status = 'retry'`,
      )
      .bind(...values),
  ]);
  if (claimed?.meta.changes !== 1) return "The daily limit was reached.";

  const account = { provider: row.provider, sender: row.sender, account: row.account, name: compact(row.name, 100), secret: await decrypt(env.TOTP_ENCRYPTION_KEYS, row.secret_ciphertext, secretContext(orgId, channel)) };
  const words = message.personId === undefined ? wordsToMember(channel, row.name, message, env.APP_URL) : wordsToPerson(channel, row.name, message.title, row.body ?? message.text);
  const result = await send(account, { to: address, ...words });
  const wait = !result.ok && result.again && !evenIfOff ? WAIT[message.attempt - 1] : undefined;
  await db.batch([
    db.prepare("UPDATE message_deliveries SET status = ?, error = ? WHERE id = ?").bind(result.ok ? "sent" : wait ? "retry" : "failed", result.ok ? "" : result.error, id),
    ...(wait ? [outboxInsert(db, MESSAGE_TOPIC, { ...message, attempt: message.attempt + 1 }, wait)] : []),
  ]);
  return result.ok ? null : result.error;
}

/** Queue job. A refusal is the organization's to solve and stands in its list, so it is no error here. */
export async function deliver(env: MessageEnv, message: Message): Promise<void> {
  await attempt(env, message, false);
}
export async function sendTest(env: MessageEnv, orgId: string, channel: MessageChannel, userId: string): Promise<void> {
  const error = await attempt(env, { id: `test:${crypto.randomUUID()}`, orgId, channel, userId, title: "Test message", path: "/notifications", attempt: 1 }, true);
  if (error) throw new AppError(422, "NOT_SENT", `Not sent. ${error}`);
}
