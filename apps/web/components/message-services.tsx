"use client";

import { doneSchema, messageServicesSchema, NOTIFICATION_KINDS, PROVIDERS, type MessageChannel, type MessageProvider, type MessageService, type NotificationKind } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { ActionButton, Failure, formatDate, Loaded, SaveForm, Section, useSave } from "@/components/app-ui";
import { notify } from "@/components/notice";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Facts, Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";

const INFO: Record<MessageProvider, { name: string; site: string; about: string; key: string; sender: string }> = {
  brevo: { name: "Brevo", site: "https://www.brevo.com", about: "Works with one confirmed email address, so you don't need your own domain.", key: "API key", sender: "The address you confirmed as a sender in Brevo." },
  resend: { name: "Resend", site: "https://resend.com", about: "Needs your own domain.", key: "API key", sender: "An address at the domain you confirmed in Resend." },
  sendgrid: { name: "SendGrid", site: "https://sendgrid.com", about: "Works with one confirmed email address or your own domain.", key: "API key", sender: "The address you confirmed as a sender in SendGrid." },
  alpha_sms: { name: "Alpha SMS", site: "https://sms.net.bd", about: "Bangladeshi numbers. You can start without your own sender name.", key: "API key", sender: "Leave it empty if you have no approved sender name." },
  bulksmsbd: { name: "BulkSMSBD", site: "https://bulksmsbd.com", about: "Bangladeshi numbers. Needs an approved sender ID.", key: "API key", sender: "The sender ID they approved for you." },
  twilio: { name: "Twilio", site: "https://www.twilio.com", about: "Numbers in most countries.", key: "Auth token", sender: "Your Twilio number with its country code, such as +15005550006." },
};
const CHANNEL: Record<MessageChannel, { title: string; about: string; kinds: NotificationKind[]; limit: string }> = {
  email: { title: "Email", about: "Goes to members who did not turn emails off.", kinds: [...NOTIFICATION_KINDS], limit: "200" },
  sms: { title: "SMS", about: "Goes only to members who added their mobile number under Notifications.", kinds: ["capital_call", "money"], limit: "50" },
};
const KINDS: Record<NotificationKind, string> = {
  approval_needed: "Something waits for their approval", request_decided: "Their request was approved or rejected", capital_call: "They are asked to pay an amount", money: "Their money, units or shares changed", announcement: "Announcements",
};
const STATUS = { sending: ["No answer yet", "outline"], sent: ["Sent", "success"], retry: ["Trying again", "outline"], failed: ["Failed", "destructive"], skipped: ["Not sent", "outline"] } as const;

const form = z.object({ sender: z.string(), account: z.string(), secret: z.string(), dailyLimit: z.string().regex(/^[1-9]\d{0,2}$/, "Enter a whole number, such as 100.") });

export function MessageServices() {
  const overview = useOrgQuery("/message-services", messageServicesSchema);
  return (
    <>
      <p className="text-sm">
        Everyone always gets notices in the app, for free. To also send email or SMS, connect your organization&apos;s own account at one of these companies. You pay that company directly, and Joint Venture adds no charge.
      </p>
      <Loaded query={overview}>
        {({ services, deliveries }) => (
          <>
            {(["email", "sms"] as const).map((channel) => <Channel key={channel} channel={channel} service={services.find((s) => s.channel === channel)} />)}
            {deliveries.length > 0 && (
              <Section title="Last messages" about="“Sent” means the company accepted it. Their website shows whether it arrived.">
                <Table
                  text
                  head={["To", "Message", "Result", "When"]}
                  keys={deliveries.map((d) => d.id)}
                  rows={deliveries.map((d) => [
                    d.personName,
                    `${CHANNEL[d.channel].title}: ${d.title}`,
                    <span key="r" className="space-y-1"><Badge variant={STATUS[d.status][1]}>{STATUS[d.status][0]}</Badge>{d.error && <span className="block text-sm break-words whitespace-normal">{d.error}</span>}</span>,
                    formatDate(d.at),
                  ])}
                />
              </Section>
            )}
          </>
        )}
      </Loaded>
    </>
  );
}

function Channel({ channel, service }: { channel: MessageChannel; service: MessageService | undefined }) {
  const { organization } = useOrganization();
  const { title, about } = CHANNEL[channel];
  if (!service) {
    return (
      <Section title={title} about={about} action={<Badge variant="outline">Not connected</Badge>}>
        <ul className="divide-y">
          {PROVIDERS[channel].map((provider) => (
            <li key={provider} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="min-w-0 flex-1 basis-48">
                <p className="font-medium">{INFO[provider].name}</p>
                <p className="text-muted-foreground text-sm">{INFO[provider].about} <Site provider={provider} /></p>
              </div>
              <PanelButton label="Connect" about={INFO[provider].name} title={`Connect ${INFO[provider].name}`}><Account channel={channel} provider={provider} /></PanelButton>
            </li>
          ))}
        </ul>
      </Section>
    );
  }
  const { provider, sender, keyHint, dailyLimit, used, enabled } = service;
  const path = `/organizations/${organization.id}/message-services/${channel}`;
  return (
    <Section title={title} about={about} action={<Badge variant={enabled ? "success" : "outline"}>{enabled ? "On" : "Off"}</Badge>}>
      <Facts items={[["Company", INFO[provider].name], ["Sent from", sender || "Their shared number"], [INFO[provider].key, `Ends in ${keyHint}`], ["Last 24 hours", `${used} of ${dailyLimit}`]]} />
      {!enabled && <p className="text-sm">Nothing is sent yet. Send yourself a test, then turn it on.</p>}
      <Kinds service={service} />
      <div className="flex flex-wrap items-start gap-2">
        <ActionButton
          label="Send me a test" about={title}
          run={async () => {
            await callApi("POST", `${path}/test`, doneSchema);
            notify(channel === "email" ? "Sent to your email address." : "Sent to your mobile number.");
          }}
        />
        <ActionButton key={String(enabled)} primary={!enabled} label={enabled ? "Turn off" : "Turn on"} about={title} run={() => callApi("PUT", path, doneSchema, change(service, { enabled: !enabled }))} />
        <PanelButton label="Change" about={title} title={`Change ${INFO[provider].name}`}><Account channel={channel} provider={provider} service={service} /></PanelButton>
        <ActionButton label="Disconnect" about={title} confirm="The key is deleted here. To stop it for good, delete it on the company's website too." run={() => callApi("DELETE", path, doneSchema)} />
      </div>
    </Section>
  );
}

const Site = ({ provider }: { provider: MessageProvider }) => (
  <a href={INFO[provider].site} target="_blank" rel="noreferrer" className="underline underline-offset-4">Open {INFO[provider].name}<span className="sr-only"> in a new tab</span></a>
);
/** An empty key keeps the one that is saved. */
const change = ({ provider, sender, account, kinds, dailyLimit, enabled, register }: MessageService, part: object) => ({ provider, sender, account, kinds, dailyLimit, enabled, register, secret: "", ...part });

function Account({ channel, provider, service }: { channel: MessageChannel; provider: MessageProvider; service?: MessageService }) {
  const { organization } = useOrganization();
  const { name, key, sender } = INFO[provider];
  return (
    <>
      <p className="text-sm">Get the {key === "API key" ? key : "auth token"} from your account at {name}. <Site provider={provider} />. It is stored encrypted, and nobody can read it here again.</p>
      <SaveForm
        schema={form}
        submitLabel="Save"
        done={service ? "Saved." : "Connected. Send yourself a test, then turn it on."}
        hidden={{ account: "" }}
        fields={[
          { name: "sender", label: channel === "email" ? "Send from this email address" : "Sender name or number", hint: sender, value: service?.sender ?? "", ...(channel === "email" ? { type: "email" as const } : {}) },
          ...(provider === "twilio" ? [{ name: "account" as const, label: "Account SID", hint: "It starts with AC.", value: service?.account ?? "" }] : []),
          { name: "secret", label: key, type: "password", autoComplete: "off", secret: true, ...(service ? { hint: `Leave it empty to keep the one that ends in ${service.keyHint}.` } : {}) },
          { name: "dailyLimit", label: `Most ${channel === "email" ? "emails" : "SMS"} in 24 hours`, hint: "Protects you from an unexpected bill. The rest stays in the app only.", numeric: true, value: String(service?.dailyLimit ?? CHANNEL[channel].limit) },
        ]}
        onSubmit={(values) =>
          callApi("PUT", `/organizations/${organization.id}/message-services/${channel}`, doneSchema, { provider, kinds: service?.kinds ?? CHANNEL[channel].kinds, enabled: service?.enabled ?? false, register: service?.register ?? false, ...values, dailyLimit: Number(values.dailyLimit) })
        }
      />
    </>
  );
}

function Kinds({ service }: { service: MessageService }) {
  const { organization } = useOrganization();
  const run = useSave();
  const save = useMutation({ mutationFn: (part: Partial<Pick<MessageService, "kinds" | "register">>) => run(() => callApi("PUT", `/organizations/${organization.id}/message-services/${service.channel}`, doneSchema, change(service, part))) });
  return (
    <>
      <fieldset disabled={save.isPending} className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Send {service.channel === "email" ? "an email" : "an SMS"} when</legend>
        {NOTIFICATION_KINDS.map((kind) => (
          <label key={kind} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={service.kinds.includes(kind)} onChange={(e) => save.mutate({ kinds: e.target.checked ? [...service.kinds, kind] : service.kinds.filter((k) => k !== kind) })} />
            {KINDS[kind]}
          </label>
        ))}
        {(organization.features.includes("people") || service.register) && (
          <div className="pt-3">
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5" checked={service.register} onChange={(e) => save.mutate({ register: e.target.checked })} />
              Also send announcements and event changes to people in the member register who have no account
            </label>
            <p className="text-muted-foreground mt-1 text-sm">Uses the {service.channel === "email" ? "email" : "phone number"} in the register, once for each family that shares one. Make sure they agreed, and for a child, that a parent did. When someone wants no messages, change that on their page in the register.</p>
          </div>
        )}
      </fieldset>
      <Failure error={save.error} />
    </>
  );
}
