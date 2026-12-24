import { z } from "zod";
import { NOTIFICATION_KINDS } from "./reports";

/** An organization sends messages through its own account at one of these, and pays that company itself. */
export const MESSAGE_CHANNELS = ["email", "sms"] as const;
export type MessageChannel = (typeof MESSAGE_CHANNELS)[number];
export const PROVIDERS = { email: ["brevo", "resend", "sendgrid"], sms: ["alpha_sms", "bulksmsbd", "twilio"] } as const;
const providerSchema = z.enum([...PROVIDERS.email, ...PROVIDERS.sms]);
export type MessageProvider = z.infer<typeof providerSchema>;

/** "01712-345678" becomes "+8801712345678". Any other number needs its country code. */
export function parsePhone(text: string): string | null {
  const digits = text.replace(/[\s().-]/g, "");
  if (/^01[3-9]\d{8}$/.test(digits)) return `+88${digits}`;
  if (/^8801[3-9]\d{8}$/.test(digits)) return `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(digits) && (!digits.startsWith("+880") || /^\+8801[3-9]\d{8}$/.test(digits)) ? digits : null;
}

const SMS_SENDER = /^(\+?\d{3,15}|[A-Za-z0-9][A-Za-z0-9 .&_-]{1,14})$/;
export const messageServiceInputSchema = z
  .object({
    provider: providerSchema,
    /** The address or name that messages come from. */
    sender: z.string().trim().max(200),
    /** Only Twilio has one beside its key. */
    account: z.string().trim().max(64).default(""),
    /** Never sent back. Empty keeps the key that is saved. */
    secret: z.string().trim().regex(/^[\x21-\x7e]{8,300}$/, "Copy the whole key, without spaces.").or(z.literal("")),
    kinds: z.array(z.enum(NOTIFICATION_KINDS)).max(NOTIFICATION_KINDS.length).transform((kinds) => NOTIFICATION_KINDS.filter((k) => kinds.includes(k))),
    // shortcut: low, because all organizations share a free queue of about 3,000 messages a day. Raise it on Workers Paid.
    dailyLimit: z.number().int().min(1, "Allow at least 1 message.").max(500, "Allow at most 500 messages."),
    enabled: z.boolean(),
    /** Also announcements and event changes to people in the member register who have no account. */
    register: z.boolean().default(false),
  })
  .superRefine((s, ctx) => {
    const wrong = (path: "sender" | "account", message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if ((PROVIDERS.email as readonly string[]).includes(s.provider)) {
      if (!z.email().safeParse(s.sender).success) wrong("sender", "Enter the email address that messages come from.");
    } else if (s.sender === "" ? s.provider !== "alpha_sms" : !SMS_SENDER.test(s.sender)) wrong("sender", "Enter the sender name or number that your provider approved.");
    if (s.provider === "twilio" ? !/^AC[0-9a-f]{32}$/.test(s.account) : s.account !== "") wrong("account", "Enter the Account SID. It starts with AC.");
  });

export const messageServiceSchema = z.object({
  channel: z.enum(MESSAGE_CHANNELS), provider: providerSchema, sender: z.string(), account: z.string(),
  /** The last characters of the key, to recognize it. */
  keyHint: z.string(), kinds: z.array(z.enum(NOTIFICATION_KINDS)), dailyLimit: z.number(), enabled: z.boolean(), register: z.boolean(),
  /** In the last 24 hours. */
  used: z.number(),
});
export type MessageService = z.infer<typeof messageServiceSchema>;
export const messageDeliverySchema = z.object({
  id: z.string(), at: z.iso.datetime(), channel: z.enum(MESSAGE_CHANNELS), personName: z.string(), title: z.string(),
  /** `sending` for more than a few minutes means the answer was lost, so it may have arrived. It is never sent again. */
  status: z.enum(["sending", "sent", "retry", "failed", "skipped"]), error: z.string(),
});
export const messageServicesSchema = z.object({ services: z.array(messageServiceSchema), deliveries: z.array(messageDeliverySchema) });

/** What can reach me outside the app, from any of my organizations. */
export const myChannelsSchema = z.object({ email: z.boolean(), sms: z.boolean(), phone: z.string() });
export const phoneInputSchema = z.object({ phone: z.string().trim().max(30).refine((p) => p === "" || parsePhone(p) !== null, "Write it as 01712345678, or with the country code, such as +447700900123.") });
