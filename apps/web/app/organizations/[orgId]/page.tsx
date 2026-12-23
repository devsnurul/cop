"use client";

import { createdSchema, doneSchema, updateOrganizationSchema } from "@cop/contracts";
import { ActionButton, SaveForm, Section } from "@/components/app-ui";
import { useOrganization } from "@/components/organization";
import { callApi } from "@/lib/api";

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
    </>
  );
}
