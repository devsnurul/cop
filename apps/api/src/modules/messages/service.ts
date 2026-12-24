import { parsePhone, PROVIDERS, type MessageChannel, type messageDeliverySchema, type MessageService, type messageServiceInputSchema } from "@cop/contracts";
import type { z } from "zod";
import { auditInsert, type AuditContext } from "../../platform/audit";
import { encrypt } from "../../platform/crypto";
import { canEmail } from "../../platform/email";
import { AppError } from "../../platform/errors";
import { guard, runGuarded } from "../../platform/guard";
import type { Access } from "../authorization/access";
import { secretContext } from "./deliver";

const DAY = 24 * 60 * 60_000;

/** The key itself is never in an answer. */
export async function overview(db: D1Database, orgId: string) {
  const [services, deliveries] = await db.batch([
    db
      .prepare(
        `SELECT channel, provider, sender, account, key_hint AS keyHint, kinds_json, daily_limit AS dailyLimit, enabled, register,
                (SELECT COUNT(*) FROM message_deliveries d WHERE d.org_id = s.org_id AND d.channel = s.channel AND d.status <> 'skipped' AND d.created_at > ?2) AS used
         FROM message_services s WHERE org_id = ?1 ORDER BY channel`,
      )
      .bind(orgId, Date.now() - DAY),
    db
      .prepare("SELECT d.id, d.created_at, d.channel, COALESCE(u.name, p.name) AS personName, d.title, d.status, d.error FROM message_deliveries d LEFT JOIN users u ON u.id = d.user_id LEFT JOIN people p ON p.org_id = d.org_id AND p.id = d.person_id WHERE d.org_id = ? ORDER BY d.created_at DESC LIMIT 30")
      .bind(orgId),
  ]);
  type Service = Omit<MessageService, "kinds" | "enabled" | "register"> & { kinds_json: string; enabled: number; register: number };
  type Delivery = Omit<z.output<typeof messageDeliverySchema>, "at"> & { created_at: number };
  return {
    services: ((services?.results ?? []) as Service[]).map(({ kinds_json, enabled, register, ...s }) => ({ ...s, register: register === 1, kinds: JSON.parse(kinds_json) as MessageService["kinds"], enabled: enabled === 1 })),
    deliveries: ((deliveries?.results ?? []) as Delivery[]).map(({ created_at, ...d }) => ({ ...d, at: new Date(created_at).toISOString() })),
  };
}

export async function saveService(env: Pick<Env, "DB" | "TOTP_ENCRYPTION_KEYS">, ctx: AuditContext, access: Access, channel: MessageChannel, input: z.output<typeof messageServiceInputSchema>) {
  const { DB: db } = env;
  const { orgId } = access;
  const { provider, sender, account, secret, kinds, dailyLimit, enabled, register } = input;
  if (!(PROVIDERS[channel] as readonly string[]).includes(provider)) throw new AppError(422, "WRONG_PROVIDER", "Choose a service from the list.");
  // A saved key belongs to one account at one company, so it is never sent to another.
  const same = await db.prepare("SELECT 1 FROM message_services WHERE org_id = ? AND channel = ? AND provider = ? AND account = ?").bind(orgId, channel, provider, account).first();
  if (!secret && !same) throw new AppError(422, "KEY_MISSING", "Enter the key.");
  const ciphertext = secret ? await encrypt(env.TOTP_ENCRYPTION_KEYS, secret, secretContext(orgId, channel)) : null;
  const saved = [provider, sender, account, JSON.stringify(kinds), dailyLimit, Number(enabled), Number(register), Date.now()];
  const stored = await runGuarded(db, [
    // Another manager may have changed the company since the check above.
    ...(ciphertext ? [] : [guard(db, "EXISTS (SELECT 1 FROM message_services WHERE org_id = ? AND channel = ? AND provider = ? AND account = ?)", orgId, channel, provider, account)]),
    ciphertext
      ? db
          .prepare(
            `INSERT INTO message_services (provider, sender, account, kinds_json, daily_limit, enabled, register, updated_at, org_id, channel, secret_ciphertext, key_hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (org_id, channel) DO UPDATE SET provider = excluded.provider, sender = excluded.sender, account = excluded.account, kinds_json = excluded.kinds_json, daily_limit = excluded.daily_limit,
               enabled = excluded.enabled, register = excluded.register, updated_at = excluded.updated_at, secret_ciphertext = excluded.secret_ciphertext, key_hint = excluded.key_hint`,
          )
          .bind(...saved, orgId, channel, ciphertext, secret.slice(-4))
      : db
          .prepare("UPDATE message_services SET provider = ?1, sender = ?2, account = ?3, kinds_json = ?4, daily_limit = ?5, enabled = ?6, register = ?7, updated_at = ?8 WHERE org_id = ?9 AND channel = ?10 AND provider = ?1 AND account = ?3")
          .bind(...saved, orgId, channel),
    auditInsert(db, ctx, {
      action: "message_service.saved", actorId: access.userId, orgId, resourceType: "message_service", resourceId: channel, metadata: { provider, sender, kinds, dailyLimit, enabled, register, newKey: secret !== "" },
    }),
  ]);
  if (!stored) throw new AppError(409, "CHANGED", "Someone else just changed this. Load the page again.");
}

export const removeService = (db: D1Database, ctx: AuditContext, access: Access, channel: MessageChannel) =>
  db.batch([
    db.prepare("DELETE FROM message_services WHERE org_id = ? AND channel = ?").bind(access.orgId, channel),
    auditInsert(db, ctx, { action: "message_service.removed", actorId: access.userId, orgId: access.orgId, resourceType: "message_service", resourceId: channel }),
  ]);

export async function myChannels(env: Pick<Env, "DB" | "EMAIL_FROM">, userId: string) {
  const row = await env.DB
    .prepare(
      `SELECT (SELECT phone FROM user_phones WHERE user_id = ?1) AS phone, SUM(s.channel = 'email') AS email, SUM(s.channel = 'sms') AS sms
       FROM message_services s JOIN memberships m ON m.org_id = s.org_id AND m.user_id = ?1 AND m.status = 'active' WHERE s.enabled = 1`,
    )
    .bind(userId)
    .first<{ phone: string | null; email: number | null; sms: number | null }>();
  return { email: canEmail(env) || (row?.email ?? 0) > 0, sms: (row?.sms ?? 0) > 0, phone: row?.phone ?? "" };
}
export async function setPhone(db: D1Database, userId: string, text: string) {
  const phone = parsePhone(text);
  await (phone
    ? db.prepare("INSERT INTO user_phones (user_id, phone) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET phone = excluded.phone").bind(userId, phone)
    : db.prepare("DELETE FROM user_phones WHERE user_id = ?").bind(userId)
  ).run();
}
