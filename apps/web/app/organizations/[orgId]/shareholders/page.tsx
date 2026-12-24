"use client";

import { commitmentSchema, createdSchema, memberSchema, shareholderSchema, type Shareholder } from "@cop/contracts";
import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Empty, Loaded, SaveForm, Section } from "@/components/app-ui";
import { add } from "@/components/figures";
import { Filters, matches, Pick, Search } from "@/components/filters";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";
import { SHAREHOLDER_STATUS } from "@/lib/shareholder-status";
import { UploadShareholders } from "./upload";

const newShareholder = z.object({
  membershipId: z.string(), kind: z.enum(["person", "entity"]), legalName: z.string().trim().min(2, "Enter at least 2 characters."), identityNumber: z.string(),
});

export default function Page() {
  const { organization, can } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema));
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema), can("contribution.read")).data;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const owes = (id: string) => add((commitments ?? []).filter((c) => c.shareholderId === id && !c.cancelled).map((c) => c.outstanding)).toString();
  const row = (s: Shareholder) => [
    <span key="name">
      <Link href={`/organizations/${organization.id}/shareholders/${s.id}`} prefetch={false} className="font-medium underline-offset-4 hover:underline">{s.legalName}</Link>
      <span className="text-muted-foreground block text-xs font-normal">{s.kind === "person" ? "Person" : "Company or group"}</span>
    </span>,
    s.identityVerified ? "Checked" : <Badge key="identity" variant="warning">Not checked</Badge>,
    ...(commitments ? [<span key="owes" className="tabular-nums">{owes(s.id) === "0" ? "Nothing" : taka(owes(s.id))}</span>] : []),
    <Badge key="status" variant={SHAREHOLDER_STATUS[s.status].variant}>{SHAREHOLDER_STATUS[s.status].label}</Badge>,
  ];
  return (
    <Section title="Register" action={can("shareholder.create") ? <div className="flex flex-wrap gap-2">{shareholders.data && <UploadShareholders list={shareholders.data} />}<Register /></div> : undefined}>
      <Loaded query={shareholders} empty={`No shareholders yet. Everyone who puts in money needs a record here.${can("shareholder.create") ? " Use Register a shareholder to add the first one, or upload a file." : ""}`}>
        {(list) => {
          const found = list.filter((s) => (!status || s.status === status) && matches(s.legalName, search));
          return (
            <>
              <Filters>
                <Search label="Search by name" value={search} onChange={setSearch} />
                <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "All" }, ...Object.entries(SHAREHOLDER_STATUS).map(([value, { label }]) => ({ value, label }))]} />
              </Filters>
              {found.length === 0 ? <Empty>Nobody matches these filters.</Empty> : <Table text head={["Name", "Identity", ...(commitments ? ["Still to pay"] : []), "Status"]} keys={found.map((s) => s.id)} rows={found.map(row)} />}
            </>
          );
        }}
      </Loaded>
    </Section>
  );
}

function Register() {
  const { organization, can } = useOrganization();
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  return (
    <PanelButton label="Register a shareholder" icon={UserPlus} variant="default">
      <p className="text-sm">Someone else must approve this. It does not give any shares or units. These details can&apos;t be changed later, so check them first.</p>
      <SaveForm
        schema={newShareholder}
        submitLabel="Send for approval"
        done="Sent for approval."
        fields={[
          {
            name: "membershipId", label: "Member", hint: "Links the record to someone who signs in here, so they see their own statement.",
            options: [{ value: "", label: "Not a member" }, ...(members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))],
          },
          { name: "kind", label: "Kind", options: [{ value: "person", label: "Person" }, { value: "entity", label: "Company or group" }] },
          { name: "legalName", label: "Full legal name" },
          { name: "identityNumber", label: "National ID, passport or registration number", secret: true, autoComplete: "off", hint: "Only people allowed to see identity documents can see this." },
        ]}
        onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/shareholders`, createdSchema, { ...values, membershipId: values.membershipId || null })}
      />
    </PanelButton>
  );
}
