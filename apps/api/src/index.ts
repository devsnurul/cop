import { createApp } from "./app";
import { APPROVAL_TOPIC, notifyApprovers, remindOverdue } from "./modules/approvals/notify";
import { applyDueEmailChanges } from "./modules/authentication/email-change";
import { applyDueRecoveries } from "./modules/authentication/recovery";
import { EVENT_TOPIC, notifyEvent } from "./modules/events/notify";
import { deliver, MESSAGE_TOPIC, type Message } from "./modules/messages/deliver";
import { ANNOUNCEMENT_TOPIC, DECIDED_TOPIC, notifyAnnouncement, notifyDecided } from "./modules/notifications/service";
import { cleanUp } from "./platform/cleanup";
import { deliverNotice, EMAIL_TOPIC, type Email } from "./platform/email";
import { checkIntegrity } from "./platform/integrity";
import { consumeOutbox, dispatchOutbox, type OutboxHandlers, type OutboxMessage } from "./platform/outbox";

const app = createApp();

const DAILY = "0 20 * * *"; // 02:00 in Dhaka

const handlers = (env: Env): OutboxHandlers => ({
  // shortcut: a crash after sending can repeat a notice. Fine for security notices.
  [EMAIL_TOPIC]: (payload, id) => deliverNotice(env, payload as Email, id),
  [MESSAGE_TOPIC]: (payload) => deliver(env, payload as Message),
  [APPROVAL_TOPIC]: (payload, id) => notifyApprovers(env, payload as Parameters<typeof notifyApprovers>[1], id),
  [DECIDED_TOPIC]: (payload, id) => notifyDecided(env, payload as Parameters<typeof notifyDecided>[1], id),
  [ANNOUNCEMENT_TOPIC]: (payload, id) => notifyAnnouncement(env, payload as Parameters<typeof notifyAnnouncement>[1], id),
  [EVENT_TOPIC]: (payload, id) => notifyEvent(env, payload as Parameters<typeof notifyEvent>[1], id),
});

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    if (event.cron === DAILY) {
      await checkIntegrity(env.DB);
      return cleanUp(env.DB);
    }
    await applyDueEmailChanges(env.DB);
    await applyDueRecoveries(env.DB);
    await remindOverdue(env.DB);
    await dispatchOutbox(env);
  },
  async queue(batch, env) {
    await consumeOutbox(batch, env, handlers(env));
  },
} satisfies ExportedHandler<Env, OutboxMessage>;
