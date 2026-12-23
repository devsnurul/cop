"use client";

import { commitmentSchema, createdSchema, formatUnits, fundDetailsSchema, type Fund } from "@cop/contracts";
import { useParams } from "next/navigation";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, Loaded, Section } from "@/components/app-ui";
import { Ask, BOX, Choose, chosen, Facts, METHODS, percent, Table, taka, takaText, toPoisha, toUnits, unitsText, useAmounts, usePeople } from "@/components/finance";
import { useDocuments } from "@/components/documents";
import { InvestmentItem } from "@/components/investment";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { callApi } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const reason = z.string().trim().min(3, "Give a reason.");

export default function Page() {
  const { poolId } = useParams<{ poolId: string }>();
  const fund = useOrgQuery(`/funds/${poolId}`, fundDetailsSchema);
  return (
    <Loaded query={fund}>
      {(f) => (
        <>
          {f.blocked && (
            <Alert>
              <AlertDescription>Units can&apos;t be bought or withdrawn now. {f.blocked}</AlertDescription>
            </Alert>
          )}
          <Section title={f.name}>
            <Facts
              items={[
                ["Worth now", taka(f.netAssets)],
                ["Cash", taka(f.cash)],
                ["Capital paid in", taka(f.capital)],
                ["Realized profit", taka(f.realizedProfit)],
                ["Profit that can be shared", taka(f.distributable)],
                ["Gain on paper, not realized", taka(f.paperChange)],
                ["Units", formatUnits(f.totalUnits)],
              ]}
            />
          </Section>
          <Section title="Holders">
            {f.holders.length === 0 ? (
              <p className="text-muted-foreground">Nobody holds units yet.</p>
            ) : (
              <Table
                head={["Shareholder", "Units", "Part", "Capital", "Agreed to pay", "Paid", "Outstanding"]}
                rows={f.holders.map((h) => [h.legalName, formatUnits(h.units), percent(h.units, f.totalUnits), taka(h.capital), taka(h.committed), taka(h.paid), taka(h.outstanding)])}
              />
            )}
          </Section>
          <Actions fund={f} />
          {f.investments.length > 0 && (
            <Section title="Investments">
              <ul className="divide-y">{f.investments.map((i) => <InvestmentItem key={i.id} investment={i} />)}</ul>
            </Section>
          )}
        </>
      )}
    </Loaded>
  );
}

const contributionForm = z.object({
  commitmentId: z.string(), documentId: z.string(), shareholderId: chosen("Choose a shareholder."), amount: takaText, receivedOn: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference."),
});
const withdrawalForm = z.object({ shareholderId: chosen("Choose a shareholder."), units: unitsText, reason });
const unitForm = z.object({ kind: z.enum(["issue", "transfer", "cancel"]), shareholderId: chosen("Choose a shareholder."), toShareholderId: z.string(), units: unitsText, reason });
const returnForm = z.object({ amount: takaText, reason });
const expenseForm = z.object({ amount: takaText, date: chosen("Choose a date."), description: z.string().trim().min(3, "Describe this.") });

function Actions({ fund: f }: { fund: Fund }) {
  const { organization, can } = useOrganization();
  const people = usePeople();
  const today = todayIn(organization.timezone);
  const who = { name: "shareholderId" as const, label: "Shareholder", options: people.length === 1 ? people : [Choose, ...people] };
  const inFund = { poolId: f.id };
  const any = (["contribution.create", "withdrawal.create", "fund.update", "expense.create"] as const).some(can);
  if (!any) return null;
  return (
    <Section title="Actions">
      <p className="text-muted-foreground text-sm">Someone else must approve each of these before anything changes.</p>
      {can("contribution.create") && people.length > 0 && <Contribution fund={f} people={people} today={today} />}
      {can("withdrawal.create") && people.length > 0 && f.ownershipMode === "dynamic" && (
        <Ask
          label="Withdraw"
          note="Only realized value is paid out. Gains that exist only on paper stay in the fund, so someone who joined at a high value can get back less than they paid."
          path="/withdrawals"
          schema={withdrawalForm}
          fields={[who, { name: "units", label: "Units to give back" }, { name: "reason", label: "Reason" }]}
          toBody={(v) => ({ ...inFund, ...v, units: toUnits(v.units) })}
        />
      )}
      {can("fund.update") && (
        <>
          <CapitalCall poolId={f.id} people={people} today={today} />
          <Ask
            label={f.ownershipMode === "fixed" ? "Issue, transfer or cancel units" : "Transfer units"}
            path="/funds/unit-changes"
            schema={unitForm}
            fields={[
              { name: "kind", label: "Change", options: f.ownershipMode === "fixed" ? [{ value: "issue", label: "Issue" }, { value: "transfer", label: "Transfer" }, { value: "cancel", label: "Cancel" }] : [{ value: "transfer", label: "Transfer" }] },
              who,
              { name: "toShareholderId", label: "Receiver", hint: "For a transfer only.", options: [{ value: "", label: "None" }, ...people] },
              { name: "units", label: "Units" },
              { name: "reason", label: "Reason" },
            ]}
            toBody={(v) => ({ ...inFund, ...v, units: toUnits(v.units), toShareholderId: v.toShareholderId || null })}
          />
          <Ask
            label="Return capital to all holders"
            note="This gives people their own money back. It is not profit."
            path="/capital-returns"
            schema={returnForm}
            fields={[{ name: "amount", label: "Total amount (BDT)" }, { name: "reason", label: "Reason" }]}
            toBody={(v) => ({ ...inFund, ...v, amount: toPoisha(v.amount) })}
          />
        </>
      )}
      {can("expense.create") && (
        <Ask
          label="Record an expense of this fund"
          path="/expenses"
          schema={expenseForm}
          fields={[{ name: "amount", label: "Amount (BDT)" }, { name: "date", label: "Date", type: "date", value: today }, { name: "description", label: "What for" }]}
          toBody={(v) => ({ ...inFund, ...v, amount: toPoisha(v.amount) })}
        />
      )}
    </Section>
  );
}

function CapitalCall({ poolId, people, today }: { poolId: string; people: { value: string; label: string }[]; today: string }) {
  const { organization } = useOrganization();
  const { inputs, lines, wrong, total, clear } = useAmounts(people);
  const [dueDate, setDueDate] = useState(today);
  const [why, setWhy] = useState("");
  const [sent, setSent] = useState(false);
  return (
    <Disclosure label="Ask shareholders to commit money">
      <p className="text-sm">Amounts can differ, and people can pay in parts. Leave a name empty to skip it.</p>
      {sent && <p role="status">Sent for approval.</p>}
      {inputs}
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="grid gap-1">Due on<input type="date" className={BOX} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="grid flex-1 gap-1">Reason<input className={BOX} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
      </div>
      <p role="status" className="text-sm">{wrong ? `The amount for ${wrong} can't be read.` : `Total ${taka(total)}`}</p>
      <ActionButton
        label="Send for approval"
        confirm={`Ask ${lines.length} ${lines.length === 1 ? "person" : "people"} for ${taka(total)} in total?`}
        run={async () => {
          setSent(false);
          await callApi("POST", `/organizations/${organization.id}/capital-calls`, createdSchema, { poolId, dueDate, reason: why, lines });
          clear();
          setWhy("");
          setSent(true);
        }}
      />
    </Disclosure>
  );
}

function Contribution({ fund: f, people, today }: { fund: Fund; people: { value: string; label: string }[]; today: string }) {
  const { can } = useOrganization();
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema), can("contribution.read"));
  const documents = useDocuments();
  const open = (commitments.data ?? []).filter((c) => c.poolId === f.id && !c.cancelled && c.outstanding !== "0");
  const evidence = (documents.data ?? []).filter((d) => d.shareholderId !== null);
  const nameOf = (id: string | null) => people.find((p) => p.value === id)?.label ?? "";
  return (
    <Ask
      label="Report money paid in"
      note={f.ownershipMode === "dynamic" ? "It buys units at their value on the day it is approved. Any amount is fine." : "It doesn't change who holds how much, because shares of this fund are fixed."}
      path="/contributions"
      schema={contributionForm}
      fields={[
        { name: "shareholderId", label: "Shareholder", options: people.length === 1 ? people : [Choose, ...people] },
        { name: "commitmentId", label: "Counts towards", options: [{ value: "", label: "Nothing agreed earlier" }, ...open.map((c) => ({ value: c.id, label: `${c.legalName}: ${taka(c.outstanding)} due ${formatDay(c.dueDate)}` }))] },
        { name: "amount", label: "Amount (BDT)" },
        { name: "receivedOn", label: "Paid on", type: "date", value: today },
        { name: "method", label: "How", options: METHODS },
        { name: "reference", label: "Reference", hint: "The number on the bank slip or receipt." },
        { name: "documentId", label: "Proof of payment", hint: "Upload the receipt on the shareholder's page first.", options: [{ value: "", label: "None" }, ...evidence.map((d) => ({ value: d.id, label: `${nameOf(d.shareholderId)}: ${d.title}` }))] },
      ]}
      toBody={(v) => ({ poolId: f.id, ...v, amount: toPoisha(v.amount), commitmentId: v.commitmentId || null, documentId: v.documentId || null })}
    />
  );
}
