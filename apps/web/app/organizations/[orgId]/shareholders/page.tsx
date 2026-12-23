"use client";

import { createdSchema, memberSchema, shareholderSchema, type Shareholder } from "@cop/contracts";
import Link from "next/link";
import { z } from "zod";
import { Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const STATUS: Record<Shareholder["status"], string> = { pending: "Waiting for approval", active: "Active", rejected: "Not approved" };
const newShareholder = z.object({
  membershipId: z.string(), kind: z.enum(["person", "entity"]), legalName: z.string().trim().min(2, "Enter at least 2 characters."), identityNumber: z.string(),
});

export default function Page() {
  const { organization, can } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema));
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("shareholder.create") && can("member.read"));
  return (
    <Section title="Shareholders">
      <Loaded query={shareholders} empty="No shareholders yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <Link href={`/organizations/${organization.id}/shareholders/${s.id}`} className="font-medium underline-offset-4 hover:underline">
                  {s.legalName}
                </Link>
                <div className="flex gap-2">
                  <Badge variant="outline">{s.identityVerified ? "Identity checked" : "Identity not checked"}</Badge>
                  <Badge variant={s.status === "active" ? "secondary" : "outline"}>{STATUS[s.status]}</Badge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {can("shareholder.create") && (
        <Disclosure label="Register a shareholder">
          <p className="text-sm">Someone else must approve this. It does not issue any shares. These details can&apos;t be changed later, so check them first.</p>
          <SaveForm
            schema={newShareholder}
            submitLabel="Send for approval"
            done="Sent for approval."
            fields={[
              {
                name: "membershipId", label: "Member",
                options: [{ value: "", label: "Not a member" }, ...(members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))],
              },
              { name: "kind", label: "Kind", options: [{ value: "person", label: "Person" }, { value: "entity", label: "Company or group" }] },
              { name: "legalName", label: "Full legal name" },
              { name: "identityNumber", label: "National ID, passport or registration number", hint: "Only people allowed to see identity documents can see this." },
            ]}
            onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/shareholders`, createdSchema, { ...values, membershipId: values.membershipId || null })}
          />
        </Disclosure>
      )}
    </Section>
  );
}
