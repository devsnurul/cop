import { createApp } from "./app";
import { consumeOutbox, dispatchOutbox, type OutboxHandlers, type OutboxMessage } from "./platform/outbox";

const app = createApp();

// Modules register their topics here, starting in Phase 3 with email.
const handlers: OutboxHandlers = {};

export default {
  fetch: app.fetch,
  async scheduled(_event, env) {
    await dispatchOutbox(env);
  },
  async queue(batch, env) {
    await consumeOutbox(batch, env, handlers);
  },
} satisfies ExportedHandler<Env, OutboxMessage>;
