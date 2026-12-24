"use client";

import { commitmentSchema, formatTaka, type Commitment, type Fund } from "@cop/contracts";
import { z } from "zod";
import { useDocuments } from "@/components/documents";
import { AskForm, Choose, chosen, METHODS, taka, takaText, toPoisha, usePeople } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, type PanelButtonProps } from "@/components/panel";
import { formatDay, todayIn } from "@/lib/dates";

const form = z.object({
  commitmentId: z.string(), documentId: z.string(), shareholderId: chosen("Choose a shareholder."), amount: takaText, receivedOn: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference."),
});
type Props = { poolId: string; ownershipMode: Fund["ownershipMode"] | undefined; /** Fills in who pays, how much and for what. */ commitment?: Commitment };

/** Someone else confirms that the money arrived. */
export function ReportPayment({ poolId, ownershipMode, commitment, ...button }: Props & Pick<PanelButtonProps, "variant" | "size" | "icon">) {
  return (
    <PanelButton {...button} label="Report money paid in" about={commitment && `${commitment.legalName}, ${commitment.poolName}`}>
      <Form poolId={poolId} ownershipMode={ownershipMode} {...(commitment && { commitment })} />
    </PanelButton>
  );
}

function Form({ poolId, ownershipMode, commitment }: Props) {
  const { organization, can } = useOrganization();
  const everyone = usePeople();
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema), can("contribution.read"));
  const documents = useDocuments();
  const people = commitment ? [{ value: commitment.shareholderId, label: commitment.legalName }] : everyone;
  const open = (commitments.data ?? []).filter((c) => c.poolId === poolId && !c.cancelled && c.outstanding !== "0");
  const evidence = (documents.data ?? []).filter((d) => d.shareholderId !== null && (!commitment || d.shareholderId === commitment.shareholderId));
  const nameOf = (id: string | null) => people.find((p) => p.value === id)?.label ?? "";
  const owed = (c: Commitment) => ({ value: c.id, label: `${c.legalName}: ${taka(c.outstanding)} due ${formatDay(c.dueDate)}` });
  return (
    <AskForm
      note={ownershipMode && (ownershipMode === "dynamic" ? "It buys units at their value on the day it is approved. Any amount is fine." : "It doesn't change who holds how much, because shares of this fund are fixed.")}
      path="/contributions"
      schema={form}
      fields={[
        { name: "shareholderId", label: "Shareholder", options: people.length === 1 ? people : [Choose, ...people] },
        { name: "commitmentId", label: "Counts towards", options: commitment ? [owed(commitment)] : [{ value: "", label: "Nothing agreed earlier" }, ...open.map(owed)] },
        { name: "amount", label: "Amount (BDT)", ...(commitment && { value: formatTaka(commitment.outstanding), hint: "A part of it is fine too." }) },
        { name: "receivedOn", label: "Paid on", type: "date", value: todayIn(organization.timezone) },
        { name: "method", label: "How", options: METHODS },
        { name: "reference", label: "Reference", hint: "The number on the bank slip or receipt." },
        { name: "documentId", label: "Proof of payment", hint: "Upload the receipt on the shareholder's page first.", options: [{ value: "", label: "None" }, ...evidence.map((d) => ({ value: d.id, label: `${nameOf(d.shareholderId)}: ${d.title}` }))] },
      ]}
      toBody={(v) => ({ poolId, ...v, amount: toPoisha(v.amount), commitmentId: v.commitmentId || null, documentId: v.documentId || null })}
    />
  );
}
