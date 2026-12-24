"use client";

import { agreementInputSchema, createdSchema, doneSchema, shareholderDetailsSchema, type ShareholderDetails } from "@cop/contracts";
import { z } from "zod";
import { ActionButton, Loaded, SaveForm, Section } from "@/components/app-ui";
import { DocumentList, UploadDocument, useDocuments } from "@/components/documents";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Statement } from "@/components/statement";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { formatDay } from "@/lib/dates";
import { useIds } from "@/lib/path";
import { SHAREHOLDER_STATUS } from "@/lib/shareholder-status";

export default function Page() {
  const { itemId: shareholderId } = useIds();
  const shareholder = useOrgQuery(`/shareholders/${shareholderId}`, shareholderDetailsSchema);
  useItemTitle(shareholder.data?.legalName);
  return <Loaded query={shareholder}>{(data) => <Details shareholder={data} />}</Loaded>;
}

function Details({ shareholder: s }: { shareholder: ShareholderDetails }) {
  const { can } = useOrganization();
  const facts = [
    ["Kind", s.kind === "person" ? "Person" : "Company or group"],
    ["Identity", s.identityVerified ? "Checked by a second person" : "Not checked yet. Upload an identity document, and someone else checks it."],
    ["Identity number", s.identityNumberHidden ? "Hidden. You need permission to see it." : s.identityNumber || "Not given"],
  ];
  return (
    <>
      <Section title="Details" action={<Badge variant={SHAREHOLDER_STATUS[s.status].variant}>{SHAREHOLDER_STATUS[s.status].label}</Badge>}>
        <dl className="grid text-sm gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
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
      <Section title="Documents" action={can("document.create") ? <UploadDocument shareholderId={s.id} /> : undefined}>
        <DocumentList shareholderId={s.id} />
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
  const add = (
    <PanelButton label="Add a person">
      <SaveForm
        schema={newRepresentative}
        submitLabel="Add"
        done="Added."
        fields={[
          { name: "kind", label: "Kind", options: [{ value: "nominee", label: "Nominee" }, { value: "authorized", label: "Authorized representative" }], hint: "A nominee receives a share if the shareholder dies. An authorized representative acts for them now." },
          { name: "name", label: "Full name" },
          { name: "relation", label: "Relation to the shareholder" },
          { name: "share", label: "Nominee's share in %", hint: "For nominees only." },
        ]}
        onSubmit={({ share, ...values }) => callApi("POST", path, createdSchema, { ...values, shareBp: values.kind === "nominee" ? toBasisPoints(share) : null })}
      />
    </PanelButton>
  );
  return (
    <Section title="Nominees and representatives" action={can("shareholder.update") ? add : undefined}>
      {s.representatives.length === 0 && <p className="text-muted-foreground text-sm">None recorded.</p>}
      <ul className="divide-y">
        {s.representatives.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <span>
              <span className="font-medium">{r.name}</span>
              <span className="text-muted-foreground block text-sm">{r.relation}, {r.shareBp === null ? "authorized to act" : `nominee for ${r.shareBp / 100}%`}</span>
            </span>
            {can("shareholder.update") && <ActionButton label="Remove" about={r.name} confirm={`Remove ${r.name}? The audit log keeps a note of it.`} run={() => callApi("DELETE", `${path}/${r.id}`, doneSchema)} />}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function Agreements({ shareholder: s }: { shareholder: ShareholderDetails }) {
  const { organization, can } = useOrganization();
  const files = (useDocuments(s.id).data ?? []).filter((d) => d.kind === "agreement");
  const record = (
    <PanelButton label="Record an agreement">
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
    </PanelButton>
  );
  return (
    <Section title="Agreements" action={can("shareholder.update") && files.length > 0 ? record : undefined}>
      {s.agreements.length === 0 && <p className="text-muted-foreground text-sm">None recorded.</p>}
      <ul className="divide-y">
        {s.agreements.map((a) => (
          <li key={a.id} className="py-3">
            <p className="font-medium">{a.title}</p>
            <p className="text-sm">
              Signed {formatDay(a.signedOn)}, in effect from {formatDay(a.effectiveFrom)}. File version {a.documentVersion}, {a.verified ? "checked" : "not checked yet"}.
            </p>
          </li>
        ))}
      </ul>
      {can("shareholder.update") && files.length === 0 && <p className="text-sm">To record an agreement, first upload the signed file below as an agreement.</p>}
    </Section>
  );
}
