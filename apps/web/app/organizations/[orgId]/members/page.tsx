"use client";

import { applicationSchema, doneSchema, memberSchema, messageSchema, type Member } from "@cop/contracts";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Empty, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { ApplicationMessages, APPLICATION_STATUS } from "@/components/application-messages";
import { Decide } from "@/components/decide";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Tabs, type Tab } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";
import { MEMBER_STATUS } from "@/lib/member-status";
import { InvitePanel, Invitations } from "./invitations";

export default function Page() {
  const { can } = useOrganization();
  const applications = useOrgQuery("/membership-applications", z.array(applicationSchema), can("application.read"));
  const tabs: Tab[] = [
    { value: "members", label: "Members", content: <Members /> },
    ...(can("application.read")
      ? [
          { value: "invitations", label: "Invitations", content: <Invitations /> },
          { value: "applications", label: "Applications", count: applications.data?.length, content: <Applications query={applications} /> },
        ]
      : []),
  ];
  return <Tabs label="Members" tabs={tabs} />;
}

const STATUS_CHOICES = [{ value: "", label: "All" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }, { value: "ended", label: "Ended" }];

function Members() {
  const { organization, can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema));
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<string>("active");
  const [role, setRole] = useState("");
  const shown = (list: Member[]) => list.filter((m) => (!status || m.status === status) && (!role || m.roles.includes(role)) && matches(`${m.name} ${m.email}`, search));
  const opens = can("role.read") || can("member.update");
  return (
    <Section title="People" action={can("application.approve") ? <InvitePanel /> : undefined}>
      <Loaded query={members}>
        {(list) => {
          const found = shown(list);
          return (
            <>
              <Filters>
                <Search label="Search by name or email" value={search} onChange={setSearch} />
                <Pick label="Status" value={status} onChange={setStatus} options={STATUS_CHOICES} />
                <Pick label="Role" value={role} onChange={setRole} options={choices("Any role", list.flatMap((m) => m.roles.map((r) => ({ value: r, label: r }))))} />
              </Filters>
              <p role="status" className="text-muted-foreground text-sm">{found.length === list.length ? `${list.length} people` : `${found.length} of ${list.length} people`}</p>
              {found.length === 0 ? <Empty>Nobody matches these filters.</Empty> : (
                <Table
                  text
                  head={["Name", "Roles", "Joined", "Status"]}
                  keys={found.map((m) => m.id)}
                  rows={found.map((m) => [
                    <div key="name" className="min-w-0">
                      {opens ? <Link prefetch={false} href={`/organizations/${organization.id}/members/${m.id}`} className="font-medium underline-offset-4 hover:underline">{m.name}</Link> : <span className="font-medium">{m.name}</span>}
                      {m.id === organization.myMembershipId && <span className="text-muted-foreground font-normal"> (you)</span>}
                      <span className="text-muted-foreground block text-xs font-normal break-all">{m.email}</span>
                    </div>,
                    m.roles.length > 0 ? m.roles.join(", ") : m.status === "active" ? <Badge key="role" variant="warning">No role yet</Badge> : "None",
                    formatDate(m.joinedAt).split(",").slice(0, -1).join(",") || formatDate(m.joinedAt),
                    <Badge key="status" variant={MEMBER_STATUS[m.status].variant}>{MEMBER_STATUS[m.status].label}</Badge>,
                  ])}
                />
              )}
            </>
          );
        }}
      </Loaded>
    </Section>
  );
}

function Applications({ query }: { query: ReturnType<typeof useOrgQuery<z.ZodArray<typeof applicationSchema>>> }) {
  const { organization, can } = useOrganization();
  return (
    <Section title="Open applications" about={`People apply with the short name "${organization.slug}".`}>
      <Loaded query={query} empty="No open applications. To bring someone in faster, send them an invitation link.">
        {(list) => (
          <ul className="divide-y">
            {list.map((a) => (
              <li key={a.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-medium">{a.applicantName}</h3>
                    <p className="text-muted-foreground text-sm break-all">{a.applicantEmail}</p>
                  </div>
                  <Badge variant="warning">{APPLICATION_STATUS[a.status]}</Badge>
                </div>
                <ApplicationMessages application={a} applicantLabel={a.applicantName} />
                <div className="flex flex-wrap items-start gap-2">
                  {can("application.approve") && <Decide request={{ id: a.approvalRequestId, operation: "membership_application", createdBy: "" }} about={a.applicantName} />}
                  {can("application.update") && (
                    <PanelButton label="Ask a question" about={a.applicantName} title={`Ask ${a.applicantName}`}>
                      <SaveForm
                        schema={messageSchema}
                        submitLabel="Send question"
                        done="Your question was sent."
                        fields={[{ name: "message", label: "Question", multiline: true }]}
                        onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/membership-applications/${a.id}/request-information`, doneSchema, values)}
                      />
                    </PanelButton>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
