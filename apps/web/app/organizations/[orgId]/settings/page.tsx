"use client";

import { announcementListSchema, announcementSchema, createdSchema, doneSchema, FEATURES, ORGANIZATION_KINDS, updateOrganizationSchema } from "@cop/contracts";
import { z } from "zod";
import { ApiAccess } from "@/components/api-access";
import { ActionButton, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { CopyButton } from "@/components/copy-button";
import { Ask } from "@/components/finance";
import { MessageServices } from "@/components/message-services";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { FEATURE_INFO, KINDS } from "@/components/organization-kind";
import { PanelButton } from "@/components/panel";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const detailsForm = updateOrganizationSchema.pick({ name: true, timezone: true });
const kindForm = z.object({ kind: z.enum(ORGANIZATION_KINDS) });
const daysForm = z.object({ days: z.string().regex(/^[1-9]\d{0,2}$/, "Enter 1 to 366 days.") });
const zones = (current: string) => [...new Set([current, ...Intl.supportedValuesOf("timeZone")])].sort().map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));

export default function Page() {
  const { can } = useOrganization();
  return (
    <Tabs
      label="Settings"
      tabs={[
        { value: "general", label: "General", content: <General /> },
        { value: "rules", label: "Rules", content: <Rules /> },
        { value: "announcements", label: "Announcements", content: <Announcements /> },
        ...(can("organization.update") ? [{ value: "messages", label: "Email and SMS", content: <MessageServices /> }] : []),
        { value: "api", label: "API and AI access", content: <ApiAccess /> },
      ]}
    />
  );
}

function General() {
  const { organization, can } = useOrganization();
  return (
    <>
      <Section title="Name and timezone">
        {can("organization.update") ? (
          <SaveForm
            schema={detailsForm}
            submitLabel="Save"
            done="Saved."
            fields={[
              { name: "name", label: "Name", value: organization.name },
              { name: "timezone", label: "Timezone", value: organization.timezone, options: zones(organization.timezone), hint: "It decides which day a payment belongs to." },
            ]}
            onSubmit={(values) => callApi("PUT", `/organizations/${organization.id}`, doneSchema, { kind: organization.kind, features: organization.features, ...values })}
          />
        ) : (
          <p className="text-sm">{organization.name}, {organization.timezone.replaceAll("_", " ")}. You need permission to change this.</p>
        )}
      </Section>
      <KindAndFeatures />
      <Section title="Short name" about="People use it to apply. It can't be changed.">
        <p className="text-lg font-semibold">{organization.slug}</p>
        <CopyButton text={organization.slug} label="Copy" />
      </Section>
    </>
  );
}

function KindAndFeatures() {
  const { organization, can } = useOrganization();
  const { id, name, timezone, kind, features } = organization;
  const change = can("organization.update");
  const save = (part: Partial<Pick<typeof organization, "kind" | "features">>) => callApi("PUT", `/organizations/${id}`, doneSchema, { name, timezone, kind, features, ...part });
  return (
    <>
      <Section title="Type">
        {change ? (
          <SaveForm schema={kindForm} submitLabel="Save type" done="Saved. Your pages stay as they are." fields={[{ name: "kind", label: "What is it?", value: kind, options: KINDS }]} onSubmit={save} />
        ) : <p className="text-sm">{KINDS.find((k) => k.value === kind)?.label}</p>}
      </Section>
      <Section title="Features" about="Turning one off only hides its pages. Its records are kept, and they are back when you turn it on again.">
        <ul className="divide-y">
          {FEATURES.map((f) => {
            const on = features.includes(f);
            const { label, about } = FEATURE_INFO[f];
            return (
              <li key={f} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="flex flex-wrap items-center gap-2 font-medium">{label} <Badge variant={on ? "success" : "outline"}>{on ? "On" : "Off"}</Badge></p>
                  <p className="text-muted-foreground text-sm">{about}</p>
                </div>
                {change && <ActionButton key={String(on)} label={on ? "Turn off" : "Turn on"} about={label} {...(on ? { confirm: "Hide these pages for everyone here?" } : {})} run={() => save({ features: on ? features.filter((x) => x !== f) : [...features, f] })} />}
              </li>
            );
          })}
        </ul>
      </Section>
    </>
  );
}

function Rules() {
  const { organization, can } = useOrganization();
  const ask = can("approval_policy.create");
  return (
    <>
      <Section title="Two-factor authentication" action={<Badge variant={organization.requireMfa ? "success" : "outline"}>{organization.requireMfa ? "Required" : "Optional"}</Badge>}>
        <p className="text-sm">
          {organization.requireMfa
            ? "Every member must use 2FA to open this organization."
            : "Each member decides. We recommend 2FA for everyone who approves money, because it still protects an account after a password or Google account is stolen."}
        </p>
        {ask && (
          <ActionButton
            label={organization.requireMfa ? "Ask to make it optional" : "Ask to require it"}
            confirm={organization.requireMfa ? "Someone else must approve this. Members can then turn 2FA off." : "Someone else must approve this. Members without 2FA are then locked out until they turn it on."}
            run={() => callApi("POST", `/organizations/${organization.id}/approvals/security`, createdSchema, { requireMfa: !organization.requireMfa })}
          />
        )}
      </Section>
      <Section title="Age of valuations">
        <p className="text-sm">Units can&apos;t be bought or withdrawn while an investment&apos;s last valuation is too old, so nobody trades at a wrong price. The limit is 90 days until your organization changes it.</p>
        {ask && <Ask label="Ask to change the limit" path="/approvals/valuation-limit" schema={daysForm} fields={[{ name: "days", label: "Oldest valuation allowed, in days", numeric: true }]} toBody={(v) => ({ days: Number(v.days) })} />}
      </Section>
    </>
  );
}

function Announcements() {
  const { organization, can } = useOrganization();
  const announcements = useOrgQuery("/announcements", announcementListSchema);
  const send = can("organization.update") && (
    <PanelButton label="New announcement" variant="default">
      <p className="text-sm">Every active member gets a notification.{organization.features.includes("people") && " People in the member register without an account get it by email or SMS, if you turned that on."} It can&apos;t be changed or taken back.</p>
      <SaveForm schema={announcementSchema} submitLabel="Send" done="Sent to every member." fields={[{ name: "title", label: "Title" }, { name: "body", label: "Announcement", multiline: true }]} onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/announcements`, createdSchema, values)} />
    </PanelButton>
  );
  return (
    <Section title="Sent to all members" action={send}>
      <Loaded query={announcements} empty="Nothing was sent yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((a) => (
              <li key={a.id} className="space-y-1 py-4">
                <h3 className="font-medium break-words">{a.title}</h3>
                <p className="text-sm break-words whitespace-pre-wrap">{a.body}</p>
                <p className="text-muted-foreground text-sm">{a.authorName}, {formatDate(a.at)}</p>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
