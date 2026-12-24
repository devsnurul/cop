"use client";

import { createdSchema, type Fund } from "@cop/contracts";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { ActionButton, Section } from "@/components/app-ui";
import { Ask, BOX, Choose, chosen, taka, takaText, toPoisha, toUnits, unitsText, useAmounts, usePeople } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { callApi } from "@/lib/api";
import { todayIn } from "@/lib/dates";

const reason = z.string().trim().min(3, "Give a reason.");
const withdrawalForm = z.object({ shareholderId: chosen("Choose a shareholder."), units: unitsText, reason });
const unitForm = z.object({ kind: z.enum(["issue", "transfer", "cancel"]), shareholderId: chosen("Choose a shareholder."), toShareholderId: z.string(), units: unitsText, reason });
const returnForm = z.object({ amount: takaText, reason });
const expenseForm = z.object({ amount: takaText, date: chosen("Choose a date."), description: z.string().trim().min(3, "Describe this.") });

type People = ReturnType<typeof usePeople>;
const who = (people: People) => ({ name: "shareholderId" as const, label: "Shareholder", options: people.length === 1 ? people : [Choose, ...people] });

export function Withdraw({ fund: f }: { fund: Fund }) {
  const { can } = useOrganization();
  const people = usePeople();
  if (!can("withdrawal.create") || people.length === 0 || f.ownershipMode !== "dynamic") return null;
  return (
    <Ask
      label="Withdraw"
      size="default"
      note="Only realized value is paid out. Gains that exist only on paper stay in the fund, so someone who joined at a high value can get back less than they paid."
      path="/withdrawals"
      schema={withdrawalForm}
      fields={[who(people), { name: "units", label: "Units to give back" }, { name: "reason", label: "Reason" }]}
      toBody={(v) => ({ poolId: f.id, ...v, units: toUnits(v.units) })}
    />
  );
}

/** What managers do with a fund, or null for people who can do none of it. */
export function useFundActions(f: Fund): ReactNode {
  const { organization, can } = useOrganization();
  const people = usePeople();
  const today = todayIn(organization.timezone);
  const fixed = f.ownershipMode === "fixed";
  if (!can("fund.update") && !can("expense.create")) return null;
  return (
    <Section title="Manage this fund">
      <p className="text-muted-foreground text-sm">Someone else must approve each of these before anything changes.</p>
      <ul className="divide-y border-t">
        {can("fund.update") && (
          <>
            <Row title="Ask for money" text="Ask shareholders to commit an amount by a date. They can pay it in parts.">
              <PanelButton label="Ask for money" title="Ask shareholders to commit money"><CapitalCall poolId={f.id} people={people} today={today} /></PanelButton>
            </Row>
            <Row title={fixed ? "Change units" : "Transfer units"} text={fixed ? "Issue, transfer or cancel units, as you agreed." : "Move units from one shareholder to another."}>
              <Ask
                label={fixed ? "Change units" : "Transfer units"}
                title={fixed ? "Issue, transfer or cancel units" : "Transfer units"}
                path="/funds/unit-changes"
                schema={unitForm}
                fields={[
                  { name: "kind", label: "Change", options: fixed ? [{ value: "issue", label: "Issue" }, { value: "transfer", label: "Transfer" }, { value: "cancel", label: "Cancel" }] : [{ value: "transfer", label: "Transfer" }] },
                  who(people),
                  { name: "toShareholderId", label: "Receiver", hint: "For a transfer only.", options: [{ value: "", label: "None" }, ...people] },
                  { name: "units", label: "Units" },
                  { name: "reason", label: "Reason" },
                ]}
                toBody={(v) => ({ poolId: f.id, ...v, units: toUnits(v.units), toShareholderId: v.toShareholderId || null })}
              />
            </Row>
            <Row title="Return capital" text="Give all holders a part of their own money back. It is not profit.">
              <Ask
                label="Return capital"
                title="Return capital to all holders"
                note="This gives people their own money back. It is not profit."
                path="/capital-returns"
                schema={returnForm}
                fields={[{ name: "amount", label: "Total amount (BDT)" }, { name: "reason", label: "Reason" }]}
                toBody={(v) => ({ poolId: f.id, ...v, amount: toPoisha(v.amount) })}
              />
            </Row>
          </>
        )}
        {can("expense.create") && (
          <Row title="Record an expense" text="A cost that this fund paid, such as a bank fee.">
            <Ask
              label="Record an expense"
              title="Record an expense of this fund"
              path="/expenses"
              schema={expenseForm}
              fields={[{ name: "amount", label: "Amount (BDT)" }, { name: "date", label: "Date", type: "date", value: today }, { name: "description", label: "What for" }]}
              toBody={(v) => ({ poolId: f.id, ...v, amount: toPoisha(v.amount) })}
            />
          </Row>
        )}
      </ul>
    </Section>
  );
}

const Row = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <li className="flex flex-wrap items-center justify-between gap-3 py-4 last:pb-0">
    <div className="min-w-0 flex-1 basis-60"><h3 className="font-medium">{title}</h3><p className="text-muted-foreground text-sm">{text}</p></div>
    {children}
  </li>
);

function CapitalCall({ poolId, people, today }: { poolId: string; people: People; today: string }) {
  const { organization } = useOrganization();
  const { inputs, lines, wrong, total } = useAmounts(people);
  const close = useClosePanel();
  const [dueDate, setDueDate] = useState(today);
  const [why, setWhy] = useState("");
  return (
    <>
      <p className="text-sm">Amounts can differ, and people can pay in parts. Leave a name empty to skip it.</p>
      {inputs}
      <p role="status" className="border-t pt-3 text-right font-semibold tabular-nums">{wrong ? <span className="text-destructive text-sm">The amount for {wrong} can&apos;t be read.</span> : `Total ${taka(total)}`}</p>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="grid gap-1">Due on<input type="date" className={BOX} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></label>
        <label className="grid flex-1 gap-1">Reason<input className={BOX} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
      </div>
      <ActionButton
        label="Send for approval"
        confirm={`Ask ${lines.length} ${lines.length === 1 ? "person" : "people"} for ${taka(total)} in total?`}
        run={async () => {
          await callApi("POST", `/organizations/${organization.id}/capital-calls`, createdSchema, { poolId, dueDate, reason: why, lines });
          close();
          notify("Sent for approval.");
        }}
      />
    </>
  );
}
