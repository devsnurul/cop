"use client";

import { commitmentSchema, formatUnits, shareholderStatementSchema, type Commitment } from "@cop/contracts";
import { Printer } from "lucide-react";
import { z } from "zod";
import { Loaded, Section } from "@/components/app-ui";
import { add, Figures, Split } from "@/components/figures";
import { percent, Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { ReportPayment } from "@/components/report-payment";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDay, todayIn } from "@/lib/dates";

const KINDS = { opening: "Capital from the old books", contribution: "Paid in", withdrawal: "Withdrawn", capital_return: "Capital returned", distribution: "Share of profit" };

/** Everything one shareholder has here. The API shows people only their own, unless their role allows more. `own` speaks to the reader. */
export function Statement({ shareholderId, own = false }: { shareholderId: string; own?: boolean }) {
  const { organization, can } = useOrganization();
  const statement = useOrgQuery(`/reports/shareholders/${shareholderId}`, shareholderStatementSchema);
  const commitments = useOrgQuery("/commitments", z.array(commitmentSchema), can("contribution.read"));
  const due = (commitments.data ?? []).filter((c) => c.shareholderId === shareholderId && !c.cancelled && c.outstanding !== "0").sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return (
    <Loaded query={statement}>
      {(s) => {
        const value = add(s.funds.map((f) => f.value));
        const withdrawable = add(s.funds.map((f) => f.withdrawable));
        const capital = add(s.funds.map((f) => f.capital));
        const gain = value - capital;
        const outstanding = add(s.funds.map((f) => f.outstanding));
        const out = s.movements.filter((m) => m.kind !== "contribution" && m.kind !== "opening");
        const total = (paid: boolean, profit: boolean) => add(out.filter((m) => m.paid === paid && (m.kind === "distribution") === profit).map((m) => m.amount));
        const [owedProfit, owedOther] = [total(false, true), total(false, false)];
        const owed = owedProfit + owedOther;
        const [firstDue] = out.filter((m) => !m.paid).map((m) => m.date).sort();
        const next = due[0];
        return (
          <>
            <Card>
              <CardHeader>
                <CardTitle><h2>{own ? `Your share, ${s.legalName}` : `Statement for ${s.legalName}`}</h2></CardTitle>
                <CardDescription>{organization.name}, {formatDay(s.date)}, in BDT</CardDescription>
                <CardAction><Button size="sm" variant="outline" onClick={() => window.print()}><Printer aria-hidden /> <span>Print<span className="max-sm:sr-only"> or save as PDF</span></span></Button></CardAction>
              </CardHeader>
              <CardContent className="space-y-6">
                {s.shares.length === 0 && s.funds.length === 0 && s.movements.length === 0 ? (
                  <p className="text-muted-foreground">No shares or units yet. They appear here when the first payment is confirmed.</p>
                ) : (
                  <>
                    <div>
                      <p className="text-muted-foreground text-sm">{own ? "You own" : "Owns"}</p>
                      <p className="text-4xl leading-tight font-semibold tracking-tight break-words sm:text-5xl">{taka(value.toString())}</p>
                      <p className="text-muted-foreground pt-1 text-sm">What the units in funds are worth now{s.shares.length > 0 && ". Shares in the organization are listed below, without a value"}.</p>
                    </div>
                    <Split
                      parts={[
                        { label: gain < 0n ? "What is left of the capital" : "Capital in the funds", amount: (gain < 0n ? value : capital).toString(), text: taka((gain < 0n ? value : capital).toString()), tone: "solid" },
                        { label: "Gain, some of it only on paper", amount: gain.toString(), text: taka(gain.toString()), tone: "paper" },
                      ]}
                    />
                    {value > 0n && (
                      <p className="text-muted-foreground text-sm">
                        {gain < 0n && `That is ${taka((-gain).toString())} less than the capital put in. `}
                        {withdrawable > 0n ? `Withdrawing everything now would pay ${taka(withdrawable.toString())}. Gains on paper are not paid out.` : "Nothing can be withdrawn at the moment. The page of each fund says why."}
                      </p>
                    )}
                    <div className="border-t pt-6">
                      <Figures
                        items={[
                          { label: "Still to pay", value: taka(outstanding.toString()), note: outstanding === 0n ? "Nothing is open." : next && `Next: ${taka(next.outstanding)} by ${formatDay(next.dueDate)}.` },
                          ...(firstDue ? [{
                            label: own ? "Owed to you" : "Owed to them", value: taka(owed.toString()),
                            note: [owedProfit > 0n && `${taka(owedProfit.toString())} is profit.`, owedOther > 0n && `${taka(owedOther.toString())} is a withdrawal or returned capital.`, `Not paid yet. Due from ${formatDay(firstDue)}.`].filter(Boolean).join(" "),
                          }] : []),
                          { label: "Received as profit", value: taka(total(true, true).toString()) },
                          { label: "Withdrawn or returned", value: taka(total(true, false).toString()), note: "Not counted as profit here." },
                        ]}
                      />
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
            {due.length > 0 && <Section title="Payments that are due"><Due list={due} /></Section>}
            {s.funds.length > 0 && (
              <Section title="Funds">
                <Table
                  head={["Fund", "Units", "Part", "Worth now", "Paid out if withdrawn now"]}
                  rows={s.funds.map((f) => [f.name, formatUnits(f.units), percent(f.units, f.totalUnits), taka(f.value), taka(f.withdrawable)])}
                />
                <p className="text-muted-foreground text-sm">Worth now includes gains that exist only on paper. A withdrawal pays realized value only.</p>
                <Table
                  head={["Fund", "Paid in", "Still to pay", "Withdrawn or returned", "Share of profit"]}
                  rows={s.funds.map((f) => [f.name, taka(f.contributed), taka(f.outstanding), taka(f.withdrawn), taka(f.profitPaid)])}
                />
                {owed > 0n && <p className="text-muted-foreground text-sm">The last two columns count only money already paid. Another {taka(owed.toString())} is owed and not paid yet.</p>}
              </Section>
            )}
            {s.shares.length > 0 && (
              <Section title="Shares in the organization">
                <Table head={["Class", "Shares", "Part"]} rows={s.shares.map((h) => [h.className, new Intl.NumberFormat("en-IN").format(BigInt(h.shares)), percent(h.shares, h.total)])} />
              </Section>
            )}
            {s.movements.length > 0 && (
              <Section title="Money in and out">
                <Table head={["What", "Date", "Amount"]} rows={s.movements.map((m) => [`${KINDS[m.kind]}${m.fund ? `, ${m.fund}` : ""}${!m.paid ? " (not paid yet)" : m.note ? ` (${m.note})` : ""}`, `${m.paid ? "" : "Due "}${formatDay(m.date)}`, taka(m.amount)])} />
              </Section>
            )}
          </>
        );
      }}
    </Loaded>
  );
}

function Due({ list }: { list: Commitment[] }) {
  const { organization, can } = useOrganization();
  const today = todayIn(organization.timezone);
  return (
    <ul className="divide-y">
      {list.map((c) => (
        <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div>
            <p className="font-medium">{taka(c.outstanding)} <span className="text-muted-foreground font-normal">to {c.poolName}</span></p>
            <p className="text-muted-foreground text-sm">Due {formatDay(c.dueDate)}. {taka(c.paid)} of {taka(c.amount)} is paid.</p>
          </div>
          <div className="flex items-center gap-3">
            {c.dueDate < today && <Badge variant="destructive">Overdue</Badge>}
            {can("contribution.create") && <ReportPayment poolId={c.poolId} ownershipMode={undefined} commitment={c} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
