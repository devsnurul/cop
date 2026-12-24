"use client";

import { accountSchema, clubEventSchema, clubMoneySchema, clubSummarySchema, type ClubMoney } from "@cop/contracts";
import { Minus, Plus } from "lucide-react";
import { z } from "zod";
import { Loaded, Pages, Section, usePages } from "@/components/app-ui";
import { Columns } from "@/components/charts";
import { Figures } from "@/components/figures";
import { AskForm, Ask, Choose, chosen, METHODS, methodName, Table, taka, takaText, toPoisha } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatDay, todayIn } from "@/lib/dates";
import { monthName } from "../numbers";
import { UploadMoney } from "./upload";

const moneyForm = z.object({
  accountId: chosen("Choose what it was for."), amount: takaText, date: chosen("Choose a date."), method: z.enum(["bank_transfer", "cheque", "cash", "other"]), reference: z.string().trim().min(2, "Enter the bank or receipt reference."),
  description: z.string().trim().min(3, "Describe what it was for."), eventId: z.string(),
});
const reverseForm = z.object({ date: chosen("Choose a date."), reason: z.string().trim().min(3, "Give a reason.") });

export default function Page() {
  const { can } = useOrganization();
  const summary = useOrgQuery("/club-money/summary", clubSummarySchema);
  return (
    <>
      <Loaded query={summary}>
        {(s) => {
          const left = BigInt(s.fees) + BigInt(s.income) - BigInt(s.spending);
          return (
            <Card>
              <CardContent className="space-y-8">
                <Figures
                  items={[
                    { label: "Fees this year", value: taka(s.fees) },
                    { label: "Other income this year", value: taka(s.income), note: "Donations, sponsors, tickets" },
                    { label: "Spending this year", value: taka(s.spending) },
                    { label: left < 0n ? "Spent more than came in" : "More came in than was spent", value: taka((left < 0n ? -left : left).toString()) },
                  ]}
                />
                <Columns title="Money in and out" note={`Each month of this year, in BDT.${s.months.some((m) => `${m.in}${m.out}`.includes("-")) ? " A reversal counts in the month it was made, so a month can be below zero." : ""}`} names={["In", "Out"]} rows={s.months.map((m) => ({ label: monthName(m.month), amounts: [m.in, m.out] }))} />
              </CardContent>
            </Card>
          );
        }}
      </Loaded>
      <Section title="All records" about="Only money that a second person approved is here.">
        {can("club_money.create") && (
          <div className="flex flex-wrap gap-2">
            <PanelButton label="Record income" icon={Plus} variant="default"><MoneyForm kind="income" /></PanelButton>
            <PanelButton label="Record spending" icon={Minus}><MoneyForm kind="spending" /></PanelButton>
            <UploadMoney />
          </div>
        )}
        <Records />
      </Section>
    </>
  );
}

const what = (m: ClubMoney) => (m.kind === "fees" ? `Fees from ${m.personName ?? "a member"}` : m.description);

function Records() {
  const { organization, can } = useOrganization();
  const records = usePages(`/organizations/${organization.id}/club-money`, clubMoneySchema);
  const change = can("club_money.create");
  const today = todayIn(organization.timezone);
  return (
    <Pages query={records} empty="Nothing is recorded yet. Fees appear here when their payment is approved.">
      {(list) => (
        <Table
          head={["What", "Date", "Account", "Amount", ...(change ? [""] : [])]}
          keys={list.map((m) => m.id)}
          rows={list.map((m) => [
            <div key="what" className="min-w-40">
              <span className="block font-medium break-words">{what(m)}</span>
              <span className="text-muted-foreground block text-xs font-normal break-words">{methodName(m.method as "cash")}, {m.reference}{m.eventTitle && `. For ${m.eventTitle}`}</span>
              {m.reversed && <Badge variant="outline" className="mt-1">Reversed</Badge>}
            </div>,
            formatDay(m.date), m.accountName,
            <span key="amount" className={m.reversed ? "text-muted-foreground line-through" : "font-medium"}>{taka(m.kind === "spending" ? `-${m.amount}` : m.amount)}</span>,
            ...(change
              ? [m.reversed ? null : (
                  <Ask
                    key="reverse"
                    label="Reverse"
                    about={`${what(m)}, ${taka(m.amount)}`}
                    title="Reverse this record"
                    note={`${what(m)}, ${taka(m.amount)}. Both records stay in the books and cancel each other.${m.kind === "fees" ? " The fees become unpaid again." : ""} Someone else must approve this.`}
                    path={`/club-money/${m.id}/reverse`}
                    schema={reverseForm}
                    fields={[{ name: "date", label: "Date", type: "date", value: today }, { name: "reason", label: "Reason" }]}
                    toBody={(v) => v}
                  />
                )]
              : []),
          ])}
        />
      )}
    </Pages>
  );
}

function MoneyForm({ kind }: { kind: "income" | "spending" }) {
  const { organization, can } = useOrganization();
  const accounts = useOrgQuery("/accounting/accounts", z.array(accountSchema));
  const today = todayIn(organization.timezone);
  const recent = new Date(Date.parse(today) - 120 * 86_400_000).toISOString();
  const events = useOrgQuery(`/events?from=${recent}`, z.array(clubEventSchema), can("event.read"));
  const income = kind === "income";
  return (
    <Loaded query={accounts}>
      {(all) => {
        // Control accounts are moved by other records, such as fees and investments.
        const options = all.filter((a) => a.type === (income ? "income" : "expense") && !a.control).map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }));
        if (options.length === 0) return <p>Accounting is not set up yet, or it has no account for this. Someone who manages the books can do that under Accounting.</p>;
        return (
          <AskForm
            note={income ? "Donations, sponsors, tickets and similar. Record membership fees on the Fees page. Someone else must approve this." : "Rent, equipment, travel and similar. Someone else must approve this."}
            path="/club-money"
            schema={moneyForm}
            fields={[
              { name: "accountId", label: income ? "What kind of income" : "What kind of cost", options: [Choose, ...options] },
              { name: "amount", label: "Amount (BDT)" },
              { name: "date", label: income ? "Received on" : "Paid on", type: "date", value: today },
              { name: "description", label: "Description" },
              { name: "method", label: "How", options: METHODS },
              { name: "reference", label: "Reference", hint: "The number on the bank slip, mobile payment or receipt." },
              { name: "eventId", label: "For an event", options: [{ value: "", label: "None" }, ...(events.data ?? []).map((e) => ({ value: e.id, label: `${e.title}, ${new Date(e.startsAt).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: organization.timezone })}` }))] },
            ]}
            toBody={(v) => ({ kind, ...v, amount: toPoisha(v.amount), eventId: v.eventId || null })}
          />
        );
      }}
    </Loaded>
  );
}
