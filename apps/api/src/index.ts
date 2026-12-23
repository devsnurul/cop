import { createApp } from "./app";
import { cleanUp } from "./platform/cleanup";
import { EMAIL_TOPIC, sendEmail, type Email } from "./platform/email";
import { consumeOutbox, dispatchOutbox, type OutboxHandlers, type OutboxMessage } from "./platform/outbox";

const app = createApp();

const DAILY = "0 20 * * *"; // 02:00 in Dhaka

const handlers = (env: Env): OutboxHandlers => ({
  // shortcut: a crash after sending can repeat a notice. Fine for security notices.
  [EMAIL_TOPIC]: (payload) => sendEmail(env, payload as Email),
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    await (event.cron === DAILY ? cleanUp(env.DB) : dispatchOutbox(env));
  },
  async queue(batch, env) {
    await consumeOutbox(batch, env, handlers(env));
  },
} satisfies ExportedHandler<Env, OutboxMessage>;
