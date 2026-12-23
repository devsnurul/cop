"use client";

import { applicationSchema, doneSchema, memberSchema, memberStatusSchema, messageSchema, type Member } from "@cop/contracts";
import Link from "next/link";
import { z } from "zod";
import { Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { ApplicationMessages, APPLICATION_STATUS } from "@/components/application-messages";
import { Decide } from "@/components/decide";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

export default function Page() {
  const { can } = useOrganization();
  return (
    <>
      {can("application.read") && <Applications />}
      <Members />
    </>
  );
}

function Applications() {
  const { organization, can } = useOrganization();
  const applications = useOrgQuery("/membership-applications", z.array(applicationSchema));
  return (
    <Section title="Applications">
      <Loaded query={applications} empty={`No open applications. People apply with the short name "${organization.slug}".`}>
        {(list) => (
          <ul className="divide-y">
            {list.map((a) => (
              <li key={a.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-medium">
                    {a.applicantName} <span className="text-muted-foreground font-normal">{a.applicantEmail}</span>
                  </h3>
                  <Badge variant="secondary">{APPLICATION_STATUS[a.status]}</Badge>
                </div>
                <ApplicationMessages application={a} applicantLabel={a.applicantName} />
                {can("application.update") && (
                  <Disclosure label="Ask a question">
                    <SaveForm
                      schema={messageSchema}
                      submitLabel="Send question"
                      done="Sent. The applicant gets an email."
                      fields={[{ name: "message", label: "Question", multiline: true }]}
                      onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/membership-applications/${a.id}/request-information`, doneSchema, values)}
                    />
                  </Disclosure>
                )}
                {can("application.approve") && <Decide request={{ id: a.approvalRequestId, operation: "membership_application", createdBy: "" }} />}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

const STATUS: Record<Member["status"], string> = { active: "Active", suspended: "Suspended", ended: "Ended" };

function Members() {
  const { organization, can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema));
  return (
    <Section title="Members">
      <Loaded query={members}>
        {(list) => (
          <ul className="divide-y">
            {list.map((m) => (
              <li key={m.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-medium">{m.name}</h3>
                    <p className="text-muted-foreground text-sm">
                      {m.email}, joined {formatDate(m.joinedAt)}
                    </p>
                  </div>
                  <Badge variant={m.status === "active" ? "secondary" : "outline"}>{STATUS[m.status]}</Badge>
                </div>
                <p className="text-sm">{m.roles.length > 0 ? m.roles.join(", ") : "No role yet"}</p>
                {can("role.read") && (
                  <Link href={`/organizations/${organization.id}/members/${m.id}`} className="text-sm underline underline-offset-4">
                    Roles and permissions of {m.name}
                  </Link>
                )}
                {can("member.update") && m.status !== "ended" && m.id !== organization.myMembershipId && <ChangeStatus member={m} />}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

function ChangeStatus({ member }: { member: Member }) {
  const { organization } = useOrganization();
  return (
    <Disclosure label="Suspend, reactivate or end">
      <SaveForm
        schema={memberStatusSchema}
        submitLabel="Save"
        done="Saved."
        fields={[
          {
            name: "status", label: "New status", hint: "Ending removes every role. The person must apply again to return.",
            options: [member.status === "active" ? { value: "suspended", label: "Suspended" } : { value: "active", label: "Active" }, { value: "ended", label: "Ended" }],
          },
          { name: "reason", label: "Reason" },
        ]}
        onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/memberships/${member.id}/status`, doneSchema, values)}
      />
    </Disclosure>
  );
}
