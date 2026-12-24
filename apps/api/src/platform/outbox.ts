import { and, asc, eq, lte, ne, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { errorFields, log } from "./log";
import { outbox } from "./schema";

export type OutboxMessage = { id: string; topic: string; payload: unknown };
export type OutboxHandlers = Record<string, (payload: unknown, messageId: string) => Promise<void>>;

const BATCH_SIZE = 100;
// A message still "sent" after this long is sent again, in case the queue lost it.
const RESEND_AFTER_MS = 60 * 60 * 1000;

/** Returns a statement to include in the same batch as the change it announces. `delayMs` is the least time before it is sent. */
export function outboxInsert(db: D1Database, topic: string, payload: unknown, delayMs = 0): D1PreparedStatement {
  const now = Date.now();
  return db
    .prepare("INSERT INTO outbox (id, topic, payload_json, available_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), topic, JSON.stringify(payload), now + delayMs, now);
}

/** Sends due messages to the queue. Messages stay due if sending fails. */
export async function dispatchOutbox(env: Pick<Env, "DB" | "OUTBOX_QUEUE">): Promise<number> {
  const db = drizzle(env.DB);
  const now = Date.now();
  const due = await db
    .select()
    .from(outbox)
    .where(and(ne(outbox.status, "done"), lte(outbox.availableAt, now)))
    // Messages through an organization's own service can be many, so they wait for everyone's notices.
    .orderBy(sql`${outbox.topic} = 'message.send'`, asc(outbox.availableAt))
    .limit(BATCH_SIZE);
  if (due.length === 0) return 0;

  await env.OUTBOX_QUEUE.sendBatch(
    due.map((m) => ({ body: { id: m.id, topic: m.topic, payload: JSON.parse(m.payloadJson) as unknown } })),
  );
  const ids = JSON.stringify(due.map((m) => m.id));
  await env.DB.prepare(
    "UPDATE outbox SET status = 'sent', available_at = ? WHERE status <> 'done' AND id IN (SELECT value FROM json_each(?))",
  )
    .bind(now + RESEND_AFTER_MS, ids)
    .run();
  return due.length;
}

/**
 * Runs each message's handler. Repeats of a finished message are ignored.
 * A crash between the handler and the update can still repeat a handler, so handlers use the
 * message ID as their idempotency key.
 */
export async function consumeOutbox(
  batch: MessageBatch<OutboxMessage>,
  env: Pick<Env, "DB">,
  handlers: OutboxHandlers,
): Promise<void> {
  const db = drizzle(env.DB);
  for (const message of batch.messages) {
    const { id, topic, payload } = message.body;
    try {
      const [row] = await db.select({ status: outbox.status }).from(outbox).where(eq(outbox.id, id));
      if (row?.status !== "done") {
        const handler = handlers[topic];
        if (!handler) throw new Error(`No handler for topic ${topic}`);
        await handler(payload, id);
        await db.update(outbox).set({ status: "done" }).where(eq(outbox.id, id));
      }
      message.ack();
    } catch (error) {
      log("error", "outbox.failed", { messageId: id, topic, ...errorFields(error) });
      message.retry();
    }
  }
}
