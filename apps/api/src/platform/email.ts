import { outboxInsert } from "./outbox";

export type Email = { to: string; subject: string; text: string };
export const EMAIL_TOPIC = "email.send";

export async function sendEmail(env: Pick<Env, "EMAIL" | "EMAIL_FROM">, email: Email): Promise<void> {
  await env.EMAIL.send({ from: { email: env.EMAIL_FROM, name: "Combination of Power" }, ...email });
}

/** For notices. Emails that contain a link with a token must use `sendEmail`, so the token is never stored. */
export function emailInsert(db: D1Database, email: Email): D1PreparedStatement {
  return outboxInsert(db, EMAIL_TOPIC, email);
}

/**
 * A site with no sender address cannot send email. It has no passwords either, because nobody could confirm or reset one,
 * and its notices are kept in the app instead.
 */
export const canEmail = (env: Pick<Env, "EMAIL_FROM">): boolean => env.EMAIL_FROM !== "";

/** Queue job for the notices above. */
export async function deliverNotice(env: Pick<Env, "DB" | "EMAIL" | "EMAIL_FROM">, email: Email, messageId: string): Promise<void> {
  if (canEmail(env)) return sendEmail(env, email);
  await env.DB
    .prepare("INSERT INTO account_notices (id, user_id, title, body, created_at) SELECT ?, id, ?, ?, ? FROM users WHERE email = ? ON CONFLICT (id) DO NOTHING")
    .bind(messageId, email.subject, email.text, Date.now(), email.to)
    .run();
}
