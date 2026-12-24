import { parsePhone, type MessageProvider } from "@cop/contracts";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliver, type Message } from "../src/modules/messages/deliver";
import { send } from "../src/modules/messages/providers";
import { notifyEvent } from "../src/modules/events/notify";
import { ANNOUNCEMENT_TOPIC, notify, notifyAnnouncement } from "../src/modules/notifications/service";
import { all, mails, testEnv, withMfa } from "./client";
import { openOrganization, type Person } from "./organization";

type Call = { url: string; headers: Headers; body: string };
let calls: Call[] = [];
let answer: () => Response | Promise<Response>;
let owner: Person;
let member: Person & { membershipId: string };
let org: Awaited<ReturnType<typeof openOrganization>>;
const SECRET = "xkey-secret-value-9876";
const email = { provider: "brevo", sender: "club@example.com", secret: SECRET, kinds: ["announcement", "money"], dailyLimit: 100, enabled: true };
const sms = { provider: "alpha_sms", sender: "", secret: SECRET, kinds: ["money"], dailyLimit: 100, enabled: true };
const put = (channel: string, body: object, person: Person = owner) => person.client.call("PUT", `${org.root}/message-services/${channel}`, body);
const overview = async () => (await owner.client.get(`${org.root}/message-services`)).data as unknown as { services: Record<string, unknown>[]; deliveries: Record<string, unknown>[] };
const idOf = async (person: Person) => String((await all("SELECT id FROM users WHERE email = ?", person.email))[0]?.id);
const queued = async () =>
  (await all("SELECT payload_json, available_at, created_at FROM outbox WHERE topic = 'message.send' AND payload_json LIKE ? ORDER BY rowid", `%${org.org}%`)).map((r) => ({ message: JSON.parse(String(r.payload_json)) as Message, wait: Number(r.available_at) - Number(r.created_at) }));
const tell = async (people: Person[], kind: "money" | "announcement" | "approval_needed" = "money") => {
  await notify(testEnv, { messageId: crypto.randomUUID(), orgId: org.org, kind, title: `News ${crypto.randomUUID()}`, path: "/funds" }, await Promise.all(people.map(idOf)));
  return (await queued()).map((q) => q.message);
};

beforeEach(async () => {
  owner = await withMfa(); // A new one each time, because one person can create only a few organizations.
  org = await openOrganization(owner, "River Club");
  member = await org.join();
  calls = [];
  answer = () => Response.json({ error: 0, messageId: "1" });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    calls.push({ url: request.url, headers: request.headers, body: await request.text() });
    return answer();
  });
});
afterEach(() => vi.restoreAllMocks());

it("reads mobile numbers the way people write them", () => {
  expect(["01712-345678", "8801712345678", "+880 1712 345678", "+447700900123"].map(parsePhone)).toEqual(["+8801712345678", "+8801712345678", "+8801712345678", "+447700900123"]);
  expect(["", "0171234567", "01212345678", "+88017123", "12345", "+8801712345678,+8801812345678"].map(parsePhone)).toEqual([null, null, null, null, null, null]);
});

it("asks each company in its own format, and only at its own address", async () => {
  const ask = async (provider: MessageProvider, reply: Response, account = "") => {
    answer = () => reply;
    const result = await send({ provider, sender: "S", account, secret: SECRET, name: 'A "B"' }, { to: "+8801712345678", subject: "Hi", text: "Text" });
    return { result, call: calls.at(-1) as Call };
  };
  const ok = { ok: true };
  const brevo = await ask("brevo", Response.json({ messageId: "1" }, { status: 201 }));
  expect([brevo.result, brevo.call.url, brevo.call.headers.get("api-key")]).toEqual([ok, "https://api.brevo.com/v3/smtp/email", SECRET]);
  expect(JSON.parse(brevo.call.body)).toEqual({ sender: { name: 'A "B"', email: "S" }, to: [{ email: "+8801712345678" }], subject: "Hi", textContent: "Text" });
  const resend = await ask("resend", Response.json({ id: "1" }));
  expect([resend.result, resend.call.url, resend.call.headers.get("authorization")]).toEqual([ok, "https://api.resend.com/emails", `Bearer ${SECRET}`]);
  expect(JSON.parse(resend.call.body)).toMatchObject({ from: '"A B" <S>', to: ["+8801712345678"], text: "Text" });
  const sendgrid = await ask("sendgrid", new Response(null, { status: 202 }));
  expect([sendgrid.result, sendgrid.call.url]).toEqual([ok, "https://api.sendgrid.com/v3/mail/send"]);
  expect(JSON.parse(sendgrid.call.body)).toMatchObject({ personalizations: [{ to: [{ email: "+8801712345678" }] }], content: [{ type: "text/plain", value: "Text" }] });
  const alpha = await ask("alpha_sms", Response.json({ error: 0 }));
  expect([alpha.result, alpha.call.url, alpha.call.body]).toEqual([ok, "https://api.sms.net.bd/sendsms", `api_key=${SECRET}&msg=Text&to=8801712345678&sender_id=S`]);
  const bulk = await ask("bulksmsbd", Response.json({ response_code: 202 }));
  expect([bulk.result, bulk.call.url, bulk.call.body]).toEqual([ok, "https://bulksmsbd.net/api/smsapi", `api_key=${SECRET}&type=text&number=8801712345678&senderid=S&message=Text`]);
  const twilio = await ask("twilio", Response.json({ sid: "1" }, { status: 201 }), "AC1");
  expect([twilio.result, twilio.call.url, twilio.call.headers.get("authorization")]).toEqual([ok, "https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json", `Basic ${btoa(`AC1:${SECRET}`)}`]);
  // These two answer 200 even when they refuse.
  expect((await ask("alpha_sms", Response.json({ error: 417, msg: `Insufficient balance for ${SECRET}` }))).result).toEqual({ ok: false, again: false, error: "Insufficient balance for …" });
  expect((await ask("bulksmsbd", Response.json({ response_code: 1011, error_message: "Wrong key" }))).result).toEqual({ ok: false, again: false, error: "Wrong key" });
  expect((await ask("resend", new Response("busy", { status: 503 }))).result).toMatchObject({ ok: false, again: true });
  // A gateway error after the message was taken must not cost twice, and a number in an error stays private.
  expect((await ask("resend", new Response("bad", { status: 502 }))).result).toEqual({ ok: false, again: false, error: "The service answered with error 502. The message may have been sent." });
  expect((await ask("twilio", Response.json({ message: "The number +8801712345678 is unverified" }, { status: 400 }))).result).toEqual({ ok: false, again: false, error: "The number … is unverified" });
  const before = calls.length;
  expect(await send({ provider: "alpha_sms", sender: "", account: "", secret: SECRET, name: "A" }, { to: "+447700900123", subject: "", text: "T" })).toMatchObject({ ok: false, again: false });
  expect(calls.length).toBe(before);
});

it("keeps the key secret and tied to its organization", async () => {
  expect((await put("email", { ...email, secret: "" })).code).toBe("KEY_MISSING");
  expect((await put("sms", email)).code).toBe("WRONG_PROVIDER");
  expect((await put("sms", { ...sms, provider: "twilio", sender: "+15005550006" })).code).toBe("INVALID_INPUT");
  expect((await put("email", email)).status).toBe(200);
  const read = await owner.client.get(`${org.root}/message-services`);
  expect(read.text).not.toContain(SECRET);
  expect((await overview()).services).toEqual([{ channel: "email", provider: "brevo", sender: "club@example.com", account: "", keyHint: "9876", kinds: ["money", "announcement"], dailyLimit: 100, enabled: true, register: false, used: 0 }]);
  const [row] = await all("SELECT secret_ciphertext FROM message_services WHERE org_id = ?", org.org);
  expect(String(row?.secret_ciphertext)).not.toContain(SECRET);
  expect(JSON.stringify(await all("SELECT metadata_json FROM audit_events WHERE org_id = ?", org.org))).not.toContain(SECRET);
  // An empty key keeps the saved one, but never for another company.
  expect((await put("email", { ...email, secret: "", dailyLimit: 5 })).status).toBe(200);
  expect((await put("email", { ...email, secret: "", provider: "resend" })).code).toBe("KEY_MISSING");
  // Copied into another organization, it does not open.
  const from = org.org;
  org = await openOrganization(owner, "Other");
  await put("email", email);
  await env.DB.prepare("UPDATE message_services SET secret_ciphertext = (SELECT secret_ciphertext FROM message_services WHERE org_id = ?) WHERE org_id = ?").bind(from, org.org).run();
  expect((await owner.client.post(`${org.root}/message-services/email/test`)).status).toBe(500);
  expect(calls).toEqual([]);
});

it("is only for people who manage the organization", async () => {
  await put("email", email);
  const outsider = await withMfa();
  for (const [person, status] of [[member, 403], [outsider, 404]] as const) {
    expect((await person.client.get(`${org.root}/message-services`)).status).toBe(status);
    expect((await put("email", email, person)).status).toBe(status);
    expect((await person.client.post(`${org.root}/message-services/email/test`)).status).toBe(status);
    expect((await person.client.call("DELETE", `${org.root}/message-services/email`)).status).toBe(status);
  }
});

it("sends each chosen notice once, through the organization's service instead of the site's", async () => {
  await put("email", email);
  await put("sms", sms);
  await member.client.call("PUT", "/notifications/phone", { phone: "01712345678" });
  const site = mails.length;
  const [first, second, ...rest] = await tell([owner, member]);
  // Both get an email. Only the member gave a number.
  const all3 = [first, second, ...rest] as Message[];
  expect(all3.map((m) => m.channel).sort()).toEqual(["email", "email", "sms"]);
  expect(JSON.stringify(all3)).not.toMatch(/01712345678|@/);
  for (const m of [...all3, ...all3]) await deliver(testEnv, m);
  expect(calls).toHaveLength(3);
  const text = calls.find((c) => c.url.includes("sms.net.bd"))?.body ?? "";
  expect(new URLSearchParams(text).get("to")).toBe("8801712345678");
  expect(new URLSearchParams(text).get("msg")).toMatch(/^River Club: News .{20,}\. [^/]+$/);
  expect(mails.length).toBe(site);
  expect(await all("SELECT 1 FROM outbox WHERE topic = 'email.send' AND payload_json LIKE '%(River Club)%' AND payload_json LIKE '%News%' AND payload_json LIKE ?", `%${member.email}%`)).toEqual([]);
  expect((await overview()).deliveries.map((d) => d.status)).toEqual(["sent", "sent", "sent"]);
  // A kind that was not chosen stays in the app.
  const count = (await queued()).length;
  await tell([member], "approval_needed");
  expect((await queued()).length).toBe(count);
});

it("respects people who said no, and people who left", async () => {
  await put("email", email);
  await put("sms", sms);
  await member.client.call("PUT", "/notifications/phone", { phone: "01712345678" });
  expect((await member.client.get("/notifications/channels")).data).toEqual({ email: true, sms: true, phone: "+8801712345678" });
  await member.client.call("PUT", "/notifications/preferences", { approval_needed: true, request_decided: true, capital_call: true, money: false, announcement: true });
  const [text, ...others] = await tell([member]);
  expect([text?.channel, others]).toEqual(["sms", []]);
  await member.client.call("PUT", "/notifications/phone", { phone: "" });
  await deliver(testEnv, text as Message);
  const [mail] = (await tell([member], "announcement")).filter((m) => m.channel === "email");
  await env.DB.prepare("UPDATE memberships SET status = 'suspended' WHERE id = ?").bind(member.membershipId).run();
  await deliver(testEnv, mail as Message);
  expect(calls).toEqual([]);
});

it("stops at the daily limit", async () => {
  await put("email", { ...email, dailyLimit: 1 });
  const sent = await tell([owner, member]);
  expect(sent).toHaveLength(1);
  // Two notices at the same moment can both be queued. The second is stopped when it is sent.
  for (const m of [...sent, { ...sent[0], id: "late" } as Message]) await deliver(testEnv, m);
  expect(calls).toHaveLength(1);
  const { services, deliveries } = await overview();
  expect(services[0]?.used).toBe(1);
  expect(deliveries.map((d) => d.status).sort()).toEqual(["sent", "skipped"]);
});

it("tries again only when the company did not take it, and at most three times", async () => {
  await put("email", email);
  answer = () => new Response("busy", { status: 503 });
  await tell([member]);
  for (let i = 0; i < 5; i++) {
    const messages = await queued();
    for (const { message } of messages.slice(-1)) await deliver(testEnv, message);
  }
  expect(calls).toHaveLength(3);
  expect((await queued()).map((q) => [q.message.attempt, q.wait])).toEqual([[1, 0], [2, 300_000], [3, 1_800_000]]);
  expect((await overview()).deliveries.map((d) => d.status)).toEqual(["failed"]);
  // Someone who turns the emails off in between gets no second try, and nothing stays "retry".
  const again = (await tell([member])).at(-1) as Message;
  await deliver(testEnv, again);
  await member.client.call("PUT", "/notifications/preferences", { approval_needed: true, request_decided: true, capital_call: true, money: false, announcement: true });
  await deliver(testEnv, (await queued()).at(-1)?.message as Message);
  expect(calls).toHaveLength(4);
  expect((await overview()).deliveries.map((d) => d.status)).toEqual(["failed", "failed"]);
  await member.client.call("PUT", "/notifications/preferences", { approval_needed: true, request_decided: true, capital_call: true, money: true, announcement: true });
  // No answer: it may have been sent, so it is not repeated.
  answer = () => Promise.reject(new Error("timeout"));
  const last = (await tell([member])).at(-1) as Message;
  await deliver(testEnv, last);
  expect((await queued()).at(-1)?.message).toEqual(last);
  // A refusal shows the company's reason.
  answer = () => Response.json({ message: "Key not found" }, { status: 401 });
  const test = await owner.client.post(`${org.root}/message-services/email/test`);
  expect([test.status, test.code, test.text.includes("Key not found")]).toEqual([422, "NOT_SENT", true]);
});

it("sends a test before it is turned on, and forgets the key when it is removed", async () => {
  await put("email", { ...email, enabled: false });
  expect((await owner.client.post(`${org.root}/message-services/email/test`)).status).toBe(200);
  expect(JSON.parse(calls[0]?.body ?? "{}")).toMatchObject({ to: [{ email: owner.email }], subject: "Test message (River Club)" });
  expect(await tell([member])).toEqual([]);
  expect((await owner.client.call("DELETE", `${org.root}/message-services/email`)).status).toBe(200);
  expect(await all("SELECT 1 FROM message_services WHERE org_id = ?", org.org)).toEqual([]);
  expect((await member.client.call("PUT", "/notifications/phone", { phone: "123" })).code).toBe("INVALID_INPUT");
});

const addPerson = async (name: string, more: object = {}) => String((await owner.client.post(`${org.root}/people`, { name, joinedOn: "2026-01-01", ...more })).data.id);
const announce = async (title: string, body: string) => {
  await owner.client.post(`${org.root}/announcements`, { title, body });
  const [row] = await all("SELECT id, payload_json FROM outbox WHERE topic = ? AND payload_json LIKE ? ORDER BY rowid DESC", ANNOUNCEMENT_TOPIC, `%${org.org}%`);
  await notifyAnnouncement(testEnv, JSON.parse(String(row?.payload_json)) as { orgId: string; title: string; id: string }, String(row?.id));
  return (await queued()).map((q) => q.message).filter((m) => m.personId !== undefined);
};
const deliverAll = async (messages: Message[]) => {
  for (const m of messages) await deliver(testEnv, m);
};
const smsTexts = () => calls.filter((c) => c.url.includes("sms.net.bd")).map((c) => new URLSearchParams(c.body));

it("tells people in the register without an account only when the club turned that on", async () => {
  await addPerson("Nila", { phone: "01811-111111", email: "Family@example.com" });
  await put("sms", { ...sms, kinds: [] });
  await put("email", { ...email, kinds: [] });
  expect(await announce("Ground closed", "Rain. Come on Friday instead.")).toEqual([]);
  await put("sms", { ...sms, kinds: [], register: true });
  await put("email", { ...email, kinds: [], register: true });

  await addPerson("Omar", { phone: "+880 1811 111111", email: "family@example.com" }); // A brother with the same number.
  await addPerson("Quiet", { phone: "01822222222", email: "quiet@example.com", noMessages: true });
  await addPerson("No contact");
  await addPerson("Has account", { phone: "01833333333", email: "own@example.com", membershipId: member.membershipId });
  const left = await addPerson("Left", { phone: "01844444444" });
  await env.DB.prepare("UPDATE people SET status = 'left' WHERE id = ?").bind(left).run();

  const messages = await announce("Ground closed", "Rain. Come on Friday instead.");
  expect(messages.map((m) => m.channel).sort()).toEqual(["email", "sms"]);
  expect(JSON.stringify(messages)).not.toMatch(/1811|@/);
  await deliverAll([...messages, ...messages]);
  expect(calls).toHaveLength(2);
  expect([smsTexts()[0]?.get("to"), smsTexts()[0]?.get("msg")]).toEqual(["8801811111111", "River Club: Ground closed. Rain. Come on Friday instead."]);
  const mail = JSON.parse(calls.find((c) => c.url.includes("brevo"))?.body ?? "{}") as { textContent: string };
  expect(mail.textContent).toContain("Rain. Come on Friday instead.\n\nYou get this because River Club has your address");
  const { deliveries } = await overview();
  expect(deliveries.map((d) => [d.personName, d.status])).toEqual([["Nila", "sent"], ["Nila", "sent"]]);
});

it("does not send to someone who said no, or once the club turned it off, while it waited", async () => {
  await put("sms", { ...sms, register: true });
  const id = await addPerson("Nila", { phone: "01811111111" });
  const [first] = await announce("One", "Text one");
  const change = { name: "Nila", memberNo: "1", joinedOn: "2026-01-01", phone: "01811111111", status: "active" };
  expect((await owner.client.call("PUT", `${org.root}/people/${id}`, { ...change, noMessages: true })).status).toBe(200);
  // An older page that doesn't know the setting leaves it as it is.
  expect((await owner.client.call("PUT", `${org.root}/people/${id}`, change)).status).toBe(200);
  await deliver(testEnv, first as Message);
  await owner.client.call("PUT", `${org.root}/people/${id}`, { ...change, noMessages: false });
  await put("sms", sms);
  await deliver(testEnv, { ...first, id: "again" } as Message);
  expect(calls).toEqual([]);
});

it("keeps one SMS short, and never queues more than the daily limit", async () => {
  await put("sms", { ...sms, dailyLimit: 2, register: true });
  for (const [i, name] of ["Aa", "Bb", "Cc"].entries()) await addPerson(name, { phone: `0181111111${i}` });
  const first = await announce("Long", "word ".repeat(200));
  expect(first).toHaveLength(2);
  // Nothing was sent yet, but both places are taken.
  expect(await announce("Second", "Text")).toHaveLength(2);
  await deliverAll(first);
  expect(smsTexts().map((t) => t.get("msg")?.length)).toEqual([160, 160]);
  await put("sms", { ...sms, dailyLimit: 3, register: true });
  await env.DB.prepare("UPDATE outbox SET status = 'done' WHERE topic = 'message.send'").run();
  const bangla = (await announce("মাঠ বন্ধ", "আজ বৃষ্টি ".repeat(50))).slice(-1);
  await deliverAll(bangla);
  expect(smsTexts().at(-1)?.get("msg")?.length).toBeLessThanOrEqual(134);
});

it("tells a team without accounts the new time and place", async () => {
  await put("sms", { ...sms, register: true });
  const [player] = [await addPerson("Player", { phone: "01811111111" }), await addPerson("Other", { phone: "01822222222" })];
  const team = String((await owner.client.post(`${org.root}/teams`, { name: "U12", sport: "Football", season: "" })).data.id);
  await env.DB.prepare("INSERT INTO team_players (org_id, team_id, person_id) VALUES (?, ?, ?)").bind(org.org, team, player).run();
  const add = env.DB.prepare("INSERT INTO events (org_id, id, title, kind, starts_at, ends_at, location, team_id, created_by, created_at) VALUES (?, 'e1', 'Practice', 'practice', ?, ?, 'North field', ?, ?, 0)");
  await add.bind(org.org, Date.UTC(2027, 0, 8, 11), Date.UTC(2027, 0, 8, 12), team, await idOf(owner)).run();
  await notifyEvent(testEnv, { orgId: org.org, eventId: "e1", cancelled: false }, crypto.randomUUID());
  await deliverAll((await queued()).map((q) => q.message));
  expect(smsTexts().map((t) => [t.get("to"), t.get("msg")])).toEqual([["8801811111111", "River Club: New time: Practice. Fri 8 Jan, 17:00, North field"]]);
});
