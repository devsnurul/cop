import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { consumeOutbox, dispatchOutbox, outboxInsert, type OutboxMessage } from "../src/platform/outbox";

const statuses = async () =>
  (await env.DB.prepare("SELECT status FROM outbox").all<{ status: string }>()).results.map((r) => r.status);

function fakeQueue() {
  const sent: OutboxMessage[] = [];
  const sendBatch = vi.fn((messages: Iterable<{ body: OutboxMessage }>) => {
    for (const m of messages) sent.push(m.body);
    return Promise.resolve();
  });
  return { sent, sendBatch, queue: { sendBatch } as unknown as Env["OUTBOX_QUEUE"] };
}

function delivery(body: OutboxMessage) {
  const message = { body, ack: vi.fn(), retry: vi.fn() };
  return { message, batch: { messages: [message] } as unknown as MessageBatch<OutboxMessage> };
}

beforeEach(() => env.DB.exec("DELETE FROM outbox"));

describe("outbox", () => {
  it("does not keep a message when its batch is rolled back", async () => {
    const bad = env.DB.prepare("INSERT INTO outbox (id) VALUES (NULL)");
    await expect(env.DB.batch([outboxInsert(env.DB, "t", {}), bad])).rejects.toThrow();
    expect(await statuses()).toEqual([]);
  });

  it("sends each message once", async () => {
    await outboxInsert(env.DB, "greet", { name: "Rahim" }).run();
    const { sent, queue } = fakeQueue();
    expect(await dispatchOutbox({ DB: env.DB, OUTBOX_QUEUE: queue })).toBe(1);
    expect(await dispatchOutbox({ DB: env.DB, OUTBOX_QUEUE: queue })).toBe(0);
    expect(sent).toMatchObject([{ topic: "greet", payload: { name: "Rahim" } }]);
  });

  it("keeps a message for later when the queue is down", async () => {
    await outboxInsert(env.DB, "greet", {}).run();
    const { queue, sendBatch, sent } = fakeQueue();
    sendBatch.mockRejectedValueOnce(new Error("queue down"));
    await expect(dispatchOutbox({ DB: env.DB, OUTBOX_QUEUE: queue })).rejects.toThrow("queue down");
    expect(await statuses()).toEqual(["pending"]);
    await dispatchOutbox({ DB: env.DB, OUTBOX_QUEUE: queue });
    expect(sent).toHaveLength(1);
  });

  it("runs the handler once when a message is delivered twice", async () => {
    await outboxInsert(env.DB, "greet", {}).run();
    const { queue, sent } = fakeQueue();
    await dispatchOutbox({ DB: env.DB, OUTBOX_QUEUE: queue });
    const greet = vi.fn(() => Promise.resolve());
    for (let i = 0; i < 2; i++) {
      const { batch, message } = delivery(sent[0]!);
      await consumeOutbox(batch, env, { greet });
      expect(message.ack).toHaveBeenCalledOnce();
    }
    expect(greet).toHaveBeenCalledOnce();
    expect(await statuses()).toEqual(["done"]);
  });

  it("retries when the handler fails or the topic is unknown", async () => {
    const fail = delivery({ id: "1", topic: "greet", payload: {} });
    await consumeOutbox(fail.batch, env, { greet: () => Promise.reject(new Error("no")) });
    const unknown = delivery({ id: "2", topic: "other", payload: {} });
    await consumeOutbox(unknown.batch, env, {});
    for (const { message } of [fail, unknown]) {
      expect(message.retry).toHaveBeenCalledOnce();
      expect(message.ack).not.toHaveBeenCalled();
    }
  });
});
