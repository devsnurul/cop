"use client";

import { agreementInputSchema, createdSchema, doneSchema, shareholderDetailsSchema, type ShareholderDetails } from "@cop/contracts";
import { useParams } from "next/navigation";
import { z } from "zod";
import { ActionButton, Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { DocumentList, UploadDocument, useDocuments } from "@/components/documents";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Statement } from "@/components/statement";
import { callApi } from "@/lib/api";

export default function Page() {
  const { shareholderId } = useParams<{ shareholderId: string }>();
  const shareholder = useOrgQuery(`/shareholders/${shareholderId}`, shareholderDetailsSchema);
  return <Loaded query={shareholder}>{(data) => <Details shareholder={data} />}</Loaded>;
}

const STATUS = { pending: "Waiting for approval", active: "Active", rejected: "Not approved" };

function Details({ shareholder: s }: { shareholder: ShareholderDetails }) {
  const { can } = useOrganization();
  const facts = [
    ["Status", STATUS[s.status]],
    ["Kind", s.kind === "person" ? "Person" : "Company or group"],
    ["Identity", s.identityVerified ? "Checked" : "Not checked yet"],
    ["Identity number", s.identityNumberHidden ? "Hidden. You need permission to see it." : s.identityNumber || "Not given"],
  ];
  return (
    <>
      <Section title={s.legalName}>
        <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </Section>
      {s.status === "active" && can("ownership.read") && <Statement shareholderId={s.id} />}
      <Representatives shareholder={s} />
      <Agreements shareholder={s} />
      <Section title="Documents">
        <DocumentList shareholderId={s.id} />
        {can("document.create") && <UploadDocument shareholderId={s.id} />}
      </Section>
    </>
  );
}

const newRepresentative = z
  .object({ kind: z.enum(["nominee", "authorized"]), name: z.string().trim().min(2, "Enter at least 2 characters."), relation: z.string().trim().min(2, "Enter at least 2 characters."), share: z.string() })
  .refine((r) => r.kind !== "nominee" || /^\d{1,3}(\.\d{1,2})?$/.test(r.share), { path: ["share"], message: "Enter a percentage, such as 50 or 33.33." });
/** "33.33" becomes 3333, without decimals in between. */
const toBasisPoints = (share: string) => {
  const [whole = "0", part = ""] = share.split(".");
  return Number(whole) * 100 + Number(part.padEnd(2, "0"));
};

function Representatives({ shareholder: s }: { shareholder: ShareholderDetails }) {
  const { organization, can } = useOrganization();
  const path = `/organizations/${organization.id}/shareholders/${s.id}/representatives`;
  return (
    <Section title="Nominees and representatives">
      {s.representatives.length === 0 && <p className="text-muted-foreground">None recorded.</p>}
      <ul className="divide-y">
        {s.representatives.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              {r.name} ({r.relation}), {r.shareBp === null ? "authorized to act" : `nominee for ${r.shareBp / 100}%`}
            </span>
            {can("shareholder.update") && <ActionButton label="Remove" confirm={`Remove ${r.name}?`} run={() => callApi("DELETE", `${path}/${r.id}`, doneSchema)} />}
          </li>
        ))}
      </ul>
      {can("shareholder.update") && (
        <Disclosure label="Add a person">
          <SaveForm
            schema={newRepresentative}
            submitLabel="Add"
            done="Added."
            fields={[
              { name: "kind", label: "Kind", options: [{ value: "nominee", label: "Nominee" }, { value: "authorized", label: "Authorized representative" }] },
              { name: "name", label: "Full name" },
              { name: "relation", label: "Relation to the shareholder" },
              { name: "share", label: "Nominee's share in %", hint: "For nominees only." },
            ]}
            onSubmit={({ share, ...values }) => callApi("POST", path, createdSchema, { ...values, shareBp: values.kind === "nominee" ? toBasisPoints(share) : null })}
          />
        </Disclosure>
      )}
    </Section>
  );
}

function Agreements({ shareholder: s }: { shareholder: ShareholderDetails }) {
  const { organization, can } = useOrganization();
  const files = (useDocuments(s.id).data ?? []).filter((d) => d.kind === "agreement");
  return (
    <Section title="Agreements">
      {s.agreements.length === 0 && <p className="text-muted-foreground">None recorded.</p>}
      <ul className="divide-y">
        {s.agreements.map((a) => (
          <li key={a.id} className="py-3">
            <p className="font-medium">{a.title}</p>
            <p className="text-sm">
              Signed {a.signedOn}, in effect from {a.effectiveFrom}. File version {a.documentVersion}, {a.verified ? "verified" : "not verified yet"}.
            </p>
          </li>
        ))}
      </ul>
      {can("shareholder.update") &&
        (files.length > 0 ? (
          <Disclosure label="Record a signed agreement">
            <SaveForm
              schema={agreementInputSchema}
              submitLabel="Record"
              done="Recorded."
              fields={[
                { name: "title", label: "Title" },
                { name: "documentId", label: "Signed file", options: files.map((d) => ({ value: d.id, label: d.title })), hint: "The newest version is used." },
                { name: "signedOn", label: "Signed on", type: "date" },
                { name: "effectiveFrom", label: "In effect from", type: "date" },
              ]}
              onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/shareholders/${s.id}/agreements`, createdSchema, values)}
            />
          </Disclosure>
        ) : (
          <p className="text-sm">To record an agreement, first upload the signed file below as an agreement.</p>
        ))}
    </Section>
  );
}
