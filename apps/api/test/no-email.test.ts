import { afterAll, beforeAll, expect, it } from "vitest";
import { deliverNotice, type Email } from "../src/platform/email";
import { consumeOutbox, type OutboxMessage } from "../src/platform/outbox";
import { all, Client, mails, newEmail, PASSWORD, testEnv, withMfa } from "./client";

const sender = testEnv.EMAIL_FROM;
let user: Awaited<ReturnType<typeof withMfa>>;
beforeAll(async () => {
  user = await withMfa(); // Signed in before the site lost its email, so the test needs no Google.
  testEnv.EMAIL_FROM = "";
});
afterAll(() => {
  testEnv.EMAIL_FROM = sender;
});

it("offers no password and no email change when the site cannot send email", async () => {
  const visitor = new Client();
  expect((await visitor.get("/auth/providers")).data).toEqual({ google: true, email: false });
  const email = newEmail();
  const calls: [string, object][] = [
    ["/auth/register", { name: "A", email, password: PASSWORD }], ["/auth/login", { email: user.email, password: PASSWORD }], ["/auth/verify-email", { token: "x" }],
    ["/auth/password/forgot", { email: user.email }], ["/auth/password/reset", { token: "x", password: PASSWORD }],
  ];
  for (const [path, body] of calls) expect([path, (await visitor.post(path, body)).status]).toEqual([path, 404]);
  for (const path of ["/auth/password/change", "/auth/password/confirm", "/auth/email-change/request"]) {
    expect((await user.client.post(path, { email, password: PASSWORD, currentPassword: PASSWORD, newPassword: `${PASSWORD} 2` })).status).toBe(404);
  }
  expect(await all("SELECT 1 FROM users WHERE email = ?", email)).toEqual([]);
  expect((await user.client.get("/users/me")).status).toBe(200);
});

it("keeps security notices in the app, once each, only for their owner", async () => {
  const sent = mails.length;
  const [row] = await all("SELECT id, payload_json FROM outbox WHERE payload_json LIKE ? AND payload_json LIKE '%2FA is on%'", `%${user.email}%`);
  const body = { id: String(row?.id), topic: "email.send", payload: JSON.parse(String(row?.payload_json)) as Email };
  const handlers = { "email.send": (payload: unknown, id: string) => deliverNotice(testEnv, payload as Email, id) };
  const batch = { messages: [{ body, ack: () => undefined, retry: () => { throw new Error("failed"); } }] } as unknown as MessageBatch<OutboxMessage>;
  await consumeOutbox(batch, testEnv, handlers);
  await deliverNotice(testEnv, body.payload, body.id);
  expect(mails.length).toBe(sent);
  const list = async (client: Client) => (await client.get("/notifications")).data as unknown as { unread: number; account: { title: string; read: boolean }[] };
  expect(await list(user.client)).toMatchObject({ unread: 1, account: [{ title: "2FA is on", read: false }] });
  await user.client.post("/notifications/read");
  expect(await list(user.client)).toMatchObject({ unread: 0, account: [{ read: true }] });
  testEnv.EMAIL_FROM = sender;
  const other = await withMfa();
  testEnv.EMAIL_FROM = "";
  expect((await list(other.client)).account).toEqual([]);
});
