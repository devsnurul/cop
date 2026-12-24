import type { MessageProvider } from "@cop/contracts";

export type Account = { provider: MessageProvider; sender: string; account: string; secret: string; /** Shown as the sender's name in an email. */ name: string };
export type Outgoing = { to: string; subject: string; text: string };
/** `again` means the company did not take the message, so another try cannot send it twice. */
export type Result = { ok: true } | { ok: false; error: string; again: boolean };

const TIMEOUT_MS = 10_000;
const json = (headers: Record<string, string>, body: object): RequestInit => ({ headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const form = (fields: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({ headers, body: new URLSearchParams(fields) });
type Answer = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");

type Provider = {
  /** Fixed here and never typed by anyone, so the server can't be sent to another address. */
  url: (a: Account) => string;
  request: (a: Account, m: Outgoing) => RequestInit;
  /** Some companies answer 200 to everything, and say in the body whether it worked. */
  worked?: (body: Answer) => boolean;
  error: (body: Answer) => string;
  onlyBangladesh?: true;
};
const PROVIDERS: Record<MessageProvider, Provider> = {
  brevo: {
    url: () => "https://api.brevo.com/v3/smtp/email",
    request: (a, m) => json({ "api-key": a.secret }, { sender: { name: a.name, email: a.sender }, to: [{ email: m.to }], subject: m.subject, textContent: m.text }),
    error: (b) => text(b.message),
  },
  resend: {
    url: () => "https://api.resend.com/emails",
    request: (a, m) => json({ authorization: `Bearer ${a.secret}` }, { from: `"${a.name.replace(/["\\<>]/g, "")}" <${a.sender}>`, to: [m.to], subject: m.subject, text: m.text }),
    error: (b) => text(b.message),
  },
  sendgrid: {
    url: () => "https://api.sendgrid.com/v3/mail/send",
    request: (a, m) =>
      json({ authorization: `Bearer ${a.secret}` }, { personalizations: [{ to: [{ email: m.to }] }], from: { email: a.sender, name: a.name }, subject: m.subject, content: [{ type: "text/plain", value: m.text }] }),
    error: (b) => text((b.errors as Answer[] | undefined)?.[0]?.message),
  },
  alpha_sms: {
    url: () => "https://api.sms.net.bd/sendsms",
    request: (a, m) => form({ api_key: a.secret, msg: m.text, to: m.to.slice(1), ...(a.sender && { sender_id: a.sender }) }),
    worked: (b) => b.error === 0,
    error: (b) => text(b.msg),
    onlyBangladesh: true,
  },
  bulksmsbd: {
    url: () => "https://bulksmsbd.net/api/smsapi",
    request: (a, m) => form({ api_key: a.secret, type: "text", number: m.to.slice(1), senderid: a.sender, message: m.text }),
    worked: (b) => Number(b.response_code) === 202,
    error: (b) => text(b.error_message),
    onlyBangladesh: true,
  },
  twilio: {
    url: (a) => `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(a.account)}/Messages.json`,
    request: (a, m) => form({ From: a.sender, To: m.to, Body: m.text }, { authorization: `Basic ${btoa(`${a.account}:${a.secret}`)}` }),
    error: (b) => text(b.message),
  },
};

export async function send(account: Account, message: Outgoing): Promise<Result> {
  const provider = PROVIDERS[account.provider];
  // Without the key, and without the phone number, which managers must not see.
  const failed = (error: string, again = false): Result => ({ ok: false, again, error: error.replaceAll(account.secret, "…").replace(/\+?\d[\d\s-]{7,}\d/g, "…").replace(/\s+/g, " ").trim().slice(0, 200) });
  if (provider.onlyBangladesh && !message.to.startsWith("+880")) return failed("This service sends only to numbers in Bangladesh.");
  let response: Response;
  let body: Answer = {};
  try {
    response = await fetch(provider.url(account), { method: "POST", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), ...provider.request(account, message) });
    const read: unknown = await response.json().catch(() => null); // SendGrid answers with nothing when it worked.
    if (read && typeof read === "object") body = read as Answer;
  } catch {
    return failed("The service did not answer in time. The message may have been sent.");
  }
  if (response.ok && (provider.worked?.(body) ?? true)) return { ok: true };
  // Any other error of 500 or more can come from a gateway after the message was taken.
  const again = response.status === 429 || response.status === 503;
  return failed(provider.error(body) || `The service answered with error ${response.status}.${response.status >= 500 && !again ? " The message may have been sent." : ""}`, again);
}
