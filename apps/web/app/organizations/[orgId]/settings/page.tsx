"use client";

import { announcementSchema, createdSchema, doneSchema, updateOrganizationSchema } from "@cop/contracts";
import { z } from "zod";
import { ActionButton, SaveForm, Section } from "@/components/app-ui";
import { Ask } from "@/components/finance";
import { useOrganization } from "@/components/organization";
import { callApi } from "@/lib/api";

const daysForm = z.object({ days: z.string().regex(/^[1-9]\d{0,2}$/, "Enter 1 to 366 days.") });

export default function Page() {
  const { organization, can } = useOrganization();
  const base = `/organizations/${organization.id}`;
  return (
    <>
      <Section title="Details">
        <p>
          People apply with the short name <strong>{organization.slug}</strong>.
        </p>
        {can("organization.update") ? (
          <SaveForm
            schema={updateOrganizationSchema}
            submitLabel="Save"
            done="Saved."
            fields={[
              { name: "name", label: "Name", value: organization.name },
              { name: "timezone", label: "Timezone", value: organization.timezone },
            ]}
            onSubmit={(values) => callApi("PUT", base, doneSchema, values)}
          />
        ) : (
          <p>Timezone: {organization.timezone}</p>
        )}
      </Section>
      <Section title="2FA">
        <p>{organization.requireMfa ? "Every member must use 2FA." : "Only members with sensitive permissions must use 2FA."}</p>
        {can("approval_policy.create") && (
          <ActionButton
            label={organization.requireMfa ? "Ask to stop requiring 2FA" : "Ask to require 2FA"}
            confirm="Someone else must approve this change. Send the request?"
            run={() => callApi("POST", `${base}/approvals/security`, createdSchema, { requireMfa: !organization.requireMfa })}
          />
        )}
      </Section>
      <Section title="Valuations">
        <p>Units can&apos;t be bought or withdrawn while an investment&apos;s last valuation is too old. The limit is 90 days until your organization changes it.</p>
        {can("approval_policy.create") && (
          <Ask label="Ask to change the limit" path="/approvals/valuation-limit" schema={daysForm} fields={[{ name: "days", label: "Oldest valuation allowed, in days", numeric: true }]} toBody={(v) => ({ days: Number(v.days) })} />
        )}
      </Section>
      {can("organization.update") && (
        <Section title="Tell every member something">
          <SaveForm schema={announcementSchema} submitLabel="Send" done="Sent." fields={[{ name: "title", label: "Title" }, { name: "body", label: "Announcement", multiline: true }]} onSubmit={(values) => callApi("POST", `${base}/announcements`, createdSchema, values)} />
        </Section>
      )}
    </>
  );
}
