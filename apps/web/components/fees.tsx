"use client";

import { createdSchema, dueSchema, formatTaka, parseTaka, personSchema, reasonSchema, type Due } from "@cop/contracts";
import Link from "next/link";
import { useId, useState } from "react";
import { z } from "zod";
import { Pages, SaveForm, usePages } from "@/components/app-ui";
import { add, Meter } from "@/components/figures";
import { Ask, BOX, Choose, chosen, METHODS, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, type PanelButtonProps } from "@/components/panel";
import { SearchSelect } from "@/components/filters";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ApiFailure, callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";
import { spread } from "@/lib/fees";

export const DUE_STATUS = {
  paid: { label: "Paid", variant: "success" },
  open: { label: "To pay", variant: "warning" },
  overdue: { label: "Overdue", variant: "destructive" },
  waived: { label: "Waived", variant: "outline" },
} as const;

export const useRegister = () => {
  const { can } = useOrganization();
  return useOrgQuery("/people", z.array(personSchema), can("person.read"));
};

/** Unpaid fees come oldest first. The API shows people only their own, unless their role allows more. */
export function useDues(status: "unpaid" | "all", personId = "") {
  const { organization } = useOrganization();
  return usePages(`/organizations/${organization.id}/dues?${new URLSearchParams({ status, ...(personId && { personId }) }).toString()}`, dueSchema);
}

type Person = { id: string; name: string };

/** `people` puts the person first, for a list with fees of several people. */
export function FeeList({ fees, people = false }: { fees: Due[]; people?: boolean }) {
  const { organization, can } = useOrganization();
  return (
    <ul className="divide-y">
      {fees.map((d) => {
        const unpaid = d.outstanding !== "0";
        const about = `${d.personName}, ${d.planName}, ${formatDay(d.periodStart)}`;
        return (
          <li key={d.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
              <div className="min-w-0">
                <h3 className="font-medium break-words">
                  {!people ? d.planName : can("person.read") ? <Link href={`/organizations/${organization.id}/people/${d.personId}`} prefetch={false} className="underline-offset-4 hover:underline">{d.personName}</Link> : d.personName}
                  {people && <span className="text-muted-foreground font-normal"> No. {d.memberNo}</span>}
                </h3>
                <p className="text-muted-foreground text-sm">{people && `${d.planName}, `}{people ? "from" : "From"} {formatDay(d.periodStart)}. Due {formatDay(d.dueOn)}.</p>
              </div>
              <div className="flex items-center gap-3">
                <Badge variant={DUE_STATUS[d.status].variant}>{DUE_STATUS[d.status].label}</Badge>
                <p className="text-lg font-semibold tabular-nums"><span className="sr-only">{unpaid ? "Still to pay: " : "Fee: "}</span>{taka(unpaid ? d.outstanding : d.amount)}</p>
              </div>
            </div>
            {unpaid && (d.paid !== "0" || d.waived !== "0") && (
              <div className="space-y-1.5">
                <Meter part={d.paid} whole={d.amount} />
                <p className="text-muted-foreground text-sm tabular-nums">{taka(d.paid)} paid{d.waived !== "0" && `, ${taka(d.waived)} waived`} of {taka(d.amount)}</p>
              </div>
            )}
            {unpaid && d.waiting !== "0" && <p className="text-sm font-medium tabular-nums">{taka(d.waiting)} waiting for approval</p>}
            {unpaid && can("club_money.create") && (
              <div className="flex flex-wrap gap-2">
                {people && <RecordPayment person={{ id: d.personId, name: d.personName }} about={about} />}
                {/* A fee is waived once. What is owed after that can only be paid. */}
                {d.waived === "0" && <Ask
                  label="Waive"
                  about={about}
                  title="Waive this fee"
                  variant="ghost"
                  note={
                    <>
                      {d.waiting !== "0" && <strong className="text-destructive mb-2 block font-medium">{taka(d.waiting)} for this fee is already waiting for approval. If that is approved first, this request can&apos;t be approved.</strong>}
                      {d.personName} will no longer owe {taka(d.outstanding)} for {d.planName}. Someone else must approve this.
                    </>
                  }
                  path={`/dues/${d.id}/waive`}
                  schema={reasonSchema}
                  fields={[{ name: "reason", label: "Reason" }]}
                  toBody={(v) => v}
                />}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Money that came in for fees. It counts once someone else approves it. */
export function RecordPayment({ person, about = person?.name, ...button }: { person?: Person } & Pick<PanelButtonProps, "variant" | "size" | "icon" | "about">) {
  return <PanelButton {...button} label="Record a payment" about={about}><PaymentForm person={person} /></PanelButton>;
}

function PaymentForm({ person }: { person: Person | undefined }) {
  const register = useRegister();
  const [id, setId] = useState(person?.id ?? "");
  const listId = useId();
  return (
    <>
      <p className="text-sm">Enter money you already received. Someone else must approve it. Until then the fees stay unpaid.</p>
      {person ? <p className="font-medium">{person.name}</p> : (
        <div className="grid max-w-md gap-1.5 text-sm">
          <label htmlFor={listId} className="font-medium">Who paid</label>
          <SearchSelect
            id={listId} label="Search by name or number" className={`${BOX} h-10 w-full text-base`} value={id} onChange={(e) => setId(e.target.value)}
            options={[Choose, ...(register.data ?? []).map((p) => ({ value: p.id, label: `${p.name}, no. ${p.memberNo}` }))]}
          />
        </div>
      )}
      {id && <UnpaidFees key={id} personId={id} />}
    </>
  );
}

function UnpaidFees({ personId }: { personId: string }) {
  const dues = useDues("unpaid", personId);
  return <Pages query={dues} empty="Nothing is unpaid here, so there is no fee to put money on.">{(fees) => <Amounts personId={personId} fees={fees} />}</Pages>;
}

const received = z.object({ receivedOn: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference.") });
const feeName = (d: Due) => `${d.planName}, ${formatDay(d.periodStart)}`;

/** The amount goes on the oldest fees first. The person can move it before sending. */
function Amounts({ personId, fees }: { personId: string; fees: Due[] }) {
  const { organization } = useOrganization();
  const [text, setText] = useState("");
  const [parts, setParts] = useState<Record<string, string>>({});
  const change = (value: string) => {
    setText(value);
    setParts(Object.fromEntries([...spread(BigInt(parseTaka(value) ?? "0"), fees)].map(([id, amount]) => [id, formatTaka(amount.toString())])));
  };
  const amountOf = (d: Due) => (parts[d.id]?.trim() ? parseTaka(parts[d.id] ?? "") : "0");
  const total = parseTaka(text);
  const placed = add(fees.map((d) => amountOf(d) ?? "0"));
  const owed = add(fees.map((d) => d.outstanding));
  const waiting = add(fees.map((d) => d.waiting));
  const wrong = fees.find((d) => amountOf(d) === null);
  const over = fees.find((d) => BigInt(amountOf(d) ?? "0") > BigInt(d.outstanding));
  const money = (value: bigint) => taka(value.toString());
  const problem =
    total === null || total === "0" ? "Enter the amount you received, such as 500."
    : BigInt(total) > owed ? `The fees shown here come to ${money(owed)}. That is less than you received.`
    : wrong ? `The amount for ${feeName(wrong)} can't be read.`
    : over ? `${feeName(over)} has only ${taka(over.outstanding)} left to pay.`
    : placed !== BigInt(total) ? `You received ${taka(total)}, and ${money(placed)} is on the fees. They must be equal.`
    : null;
  return (
    <>
      {waiting > 0n && (
        <Alert variant="destructive">
          <AlertDescription>{money(waiting)} for these fees is already waiting for approval. Check that this is not the same payment. New money goes only on the rest.</AlertDescription>
        </Alert>
      )}
      <label className="grid max-w-md gap-1.5 text-sm font-medium">
        Amount received (BDT)
        <input inputMode="decimal" className={`${BOX} h-10 text-base font-normal`} value={text} onChange={(e) => change(e.target.value)} />
        <span className="text-muted-foreground font-normal">It goes on the oldest fees first. You can change that below.</span>
      </label>
      <fieldset className="bg-background space-y-3 rounded-lg border p-4">
        <legend className="sr-only">Amount for each fee</legend>
        {fees.map((d) => (
          <label key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="min-w-0 break-words">{feeName(d)}<span className="text-muted-foreground block">{taka(d.outstanding)} unpaid{d.status === "overdue" && ", overdue"}{d.waiting !== "0" && `, ${taka(d.waiting)} waiting for approval`}</span></span>
            <input inputMode="decimal" placeholder="0" aria-invalid={d === wrong || d === over} className={`${BOX} w-36 text-right`} value={parts[d.id] ?? ""} onChange={(e) => setParts({ ...parts, [d.id]: e.target.value })} />
          </label>
        ))}
        <p role="status" className={problem && text ? "text-destructive text-sm" : "text-muted-foreground text-sm"}>{text ? (problem ?? `All of ${taka(total ?? "0")} is on the fees.`) : `${money(owed)} is unpaid.`}</p>
      </fieldset>
      <SaveForm
        schema={received}
        submitLabel="Send for approval"
        done="Sent for approval."
        fields={[
          { name: "receivedOn", label: "Received on", type: "date", value: todayIn(organization.timezone) },
          { name: "method", label: "How", options: METHODS },
          { name: "reference", label: "Reference", hint: "The number on the bank slip, mobile payment or receipt. If one transfer paid for several people, add this person's name after it." },
        ]}
        onSubmit={async (values) => {
          if (problem) throw new ApiFailure("NOT_READY", text ? "Check the amounts above first." : problem);
          const lines = fees.map((d) => ({ dueId: d.id, amount: amountOf(d) ?? "0" })).filter((l) => l.amount !== "0");
          await callApi("POST", `/organizations/${organization.id}/dues/payments`, createdSchema, { personId, ...values, lines });
        }}
      />
    </>
  );
}
