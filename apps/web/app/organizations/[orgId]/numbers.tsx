"use client";

import { dashboardSchema, type Dashboard } from "@cop/contracts";
import { TriangleAlert } from "lucide-react";
import { Loaded, Section } from "@/components/app-ui";
import { Bars, Columns, Trend } from "@/components/charts";
import { Figures, Results, Split } from "@/components/figures";
import { Facts, Table, taka } from "@/components/finance";
import { useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Card, CardContent } from "@/components/ui/card";

export const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });
const above0 = (value: bigint) => (value > 0n ? value : 0n);

export function Numbers() {
  const dashboard = useOrgQuery("/analytics/dashboard", dashboardSchema);
  return <Loaded query={dashboard}>{(data) => <Everything data={data} />}</Loaded>;
}

function Everything({ data: { totals: t, months, investments, risks, forecast } }: { data: Dashboard }) {
  const active = investments.filter((i) => i.status === "active");
  // Cash at the end of each month, worked back from the cash there is now.
  const cash = months.map((m, at) => ({ label: monthName(m.month), amounts: [months.slice(at + 1).reduce((left, later) => left - BigInt(later.cash), BigInt(t.cash)).toString()] }));
  const byCategory = new Map<string, bigint>();
  for (const i of active) byCategory.set(i.category, (byCategory.get(i.category) ?? 0n) + BigInt(i.value));
  const largestFirst = (rows: { label: string; amounts: string[] }[]) => rows.sort((a, b) => (BigInt(b.amounts[0] ?? "0") > BigInt(a.amounts[0] ?? "0") ? 1 : -1));
  return (
    <>
      <Worth totals={t} />
      <Results realized={taka(t.realizedProfit)} paper={taka(t.paperChange)} />
      {risks.length > 0 && (
        <Section title="Worth checking">
          <ul className="space-y-2">
            {risks.map((r) => <li key={r} className="flex gap-3"><TriangleAlert aria-hidden className="text-warning mt-1 size-4 shrink-0" /><span className="min-w-0 break-words">{r}</span></li>)}
          </ul>
        </Section>
      )}
      <Card>
        <CardContent className="grid gap-10 lg:grid-cols-2 lg:gap-8">
          <Trend title="Cash and bank" note="At the end of each month, in BDT" name="Cash" rows={cash} />
          <Columns title="Income and expenses" note="Realized results of each month, in BDT" names={["Income", "Expenses"]} rows={months.map((m) => ({ label: monthName(m.month), amounts: [m.income, m.expenses] }))} />
        </CardContent>
      </Card>
      {active.length > 0 && (
        <Section title="Where the money is">
          <div className="grid gap-10 lg:grid-cols-2 lg:gap-8">
            <Bars title="By category" note="Value now, in BDT" head="Category" name="Value now" rows={largestFirst([...byCategory].map(([label, value]) => ({ label, amounts: [value.toString()] })))} />
            <Bars title="By investment" note="Value now, in BDT. The 10 largest." head="Investment" name="Value now" rows={largestFirst(active.map((i) => ({ label: i.name, amounts: [i.value] }))).slice(0, 10)} />
          </div>
        </Section>
      )}
      <Section title="Estimate for the next three months">
        <p className="text-muted-foreground max-w-prose text-sm">This adds what people agreed to pay, what is owed to them, and the average profit of the last three full months. It is not a promise.</p>
        <Table head={["Month", "To come in", "To pay out", "Usual profit", "Cash at the end"]} rows={forecast.map((f) => [monthName(f.month), taka(f.expectedIn), taka(f.expectedOut), taka(f.usualProfit), taka(f.cash)])} />
      </Section>
    </>
  );
}

/** What is left after debts, and what it is made of. */
function Worth({ totals: t }: { totals: Dashboard["totals"] }) {
  const paper = above0(BigInt(t.paperChange));
  const invested = above0(BigInt(t.investmentValue)) - paper;
  const rest = BigInt(t.assets) - BigInt(t.cash) - BigInt(t.investmentValue);
  return (
    <Card>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-muted-foreground text-sm">Worth now, after debts</p>
            <p className="text-4xl leading-tight font-semibold tracking-tight break-words sm:text-5xl">{taka(t.equity)}</p>
          </div>
          <PanelButton label="More figures" title="All figures today">
            <Facts
              items={[
                ["Assets", taka(t.assets)], ["Liabilities", taka(t.liabilities)], ["Equity", taka(t.equity)],
                ["Cash and bank", taka(t.cash)], ["Shareholder capital", taka(t.capital)], ["Owed to shareholders", taka(t.payable)],
                ["Invested, at cost", taka(t.invested)], ["Investments, value now", taka(t.investmentValue)], ["Gain on paper, not realized", taka(t.paperChange)],
                ["Realized profit", taka(t.realizedProfit)], ["Expenses", taka(t.expenses)], ["Shareholders still to pay", taka(t.outstanding)],
              ]}
            />
          </PanelButton>
        </div>
        <Split
          parts={[
            { label: "Cash and bank", amount: t.cash, text: taka(t.cash), tone: "soft" },
            { label: "Investments", amount: invested.toString(), text: taka(invested.toString()), tone: "solid" },
            { label: "Gain on paper", amount: paper.toString(), text: taka(paper.toString()), tone: "paper" },
            { label: "Other", amount: rest.toString(), text: taka(rest.toString()), tone: "other" },
          ]}
        />
        {BigInt(t.liabilities) > 0n && <p className="text-muted-foreground text-sm">These add up to {taka(t.assets)}, and {taka(t.liabilities)} of it is owed.</p>}
        <div className="border-t pt-6">
          <Figures
            items={[
              { label: "Cash and bank", value: taka(t.cash), note: BigInt(t.payable) > 0n && `${taka(t.payable)} is owed to shareholders.` },
              { label: "Investments, value now", value: taka(t.investmentValue), note: `They cost ${taka(t.invested)}.` },
              { label: "Shareholders still to pay", value: taka(t.outstanding), note: t.outstanding === "0" ? "Nobody has anything open." : "What they agreed to and did not pay yet." },
            ]}
          />
        </div>
      </CardContent>
    </Card>
  );
}
