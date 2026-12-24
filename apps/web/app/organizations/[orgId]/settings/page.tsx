"use client";

import { announcementListSchema, announcementSchema, createdSchema, doneSchema, updateOrganizationSchema } from "@cop/contracts";
import { z } from "zod";
import { ApiAccess } from "@/components/api-access";
import { ActionButton, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { CopyButton } from "@/components/copy-button";
import { Ask } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const daysForm = z.object({ days: z.string().regex(/^[1-9]\d{0,2}$/, "Enter 1 to 366 days.") });
const zones = (current: string) => [...new Set([current, ...Intl.supportedValuesOf("timeZone")])].sort().map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") }));

export default function Page() {
  return (
    <Tabs
      label="Settings"
      tabs={[
        { value: "general", label: "General", content: <General /> },
        { value: "rules", label: "Rules", content: <Rules /> },
        { value: "announcements", label: "Announcements", content: <Announcements /> },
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
            schema={updateOrganizationSchema}
            submitLabel="Save"
            done="Saved."
            fields={[
              { name: "name", label: "Name", value: organization.name },
              { name: "timezone", label: "Timezone", value: organization.timezone, options: zones(organization.timezone), hint: "It decides which day a payment belongs to." },
            ]}
            onSubmit={(values) => callApi("PUT", `/organizations/${organization.id}`, doneSchema, values)}
          />
        ) : (
          <p className="text-sm">{organization.name}, {organization.timezone.replaceAll("_", " ")}. You need permission to change this.</p>
        )}
      </Section>
      <Section title="Short name" about="People use it to apply. It can't be changed.">
        <p className="text-lg font-semibold">{organization.slug}</p>
        <CopyButton text={organization.slug} label="Copy" />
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
      <p className="text-sm">Every active member gets a notification. It can&apos;t be changed or taken back.</p>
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
