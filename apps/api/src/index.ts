import { createApp } from "./app";
import { APPROVAL_TOPIC, notifyApprovers, remindOverdue } from "./modules/approvals/notify";
import { applyDueEmailChanges } from "./modules/authentication/email-change";
import { applyDueRecoveries } from "./modules/authentication/recovery";
import { cleanUp } from "./platform/cleanup";
import { EMAIL_TOPIC, sendEmail, type Email } from "./platform/email";
import { consumeOutbox, dispatchOutbox, type OutboxHandlers, type OutboxMessage } from "./platform/outbox";

const app = createApp();

const DAILY = "0 20 * * *"; // 02:00 in Dhaka

const handlers = (env: Env): OutboxHandlers => ({
  // shortcut: a crash after sending can repeat a notice. Fine for security notices.
  [EMAIL_TOPIC]: (payload) => sendEmail(env, payload as Email),
  [APPROVAL_TOPIC]: (payload) => notifyApprovers(env, payload as Parameters<typeof notifyApprovers>[1]),
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    if (event.cron === DAILY) return cleanUp(env.DB);
    await applyDueEmailChanges(env.DB);
    await applyDueRecoveries(env.DB);
    await remindOverdue(env.DB);
    await dispatchOutbox(env);
  },
  async queue(batch, env) {
    await consumeOutbox(batch, env, handlers(env));
  },
} satisfies ExportedHandler<Env, OutboxMessage>;
