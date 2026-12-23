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
