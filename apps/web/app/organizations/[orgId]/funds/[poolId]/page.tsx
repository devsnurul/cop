"use client";

import { formatUnits, fundDetailsSchema, type Fund } from "@cop/contracts";
import { ArrowDownToLine, TriangleAlert } from "lucide-react";
import type { z } from "zod";
import { Empty, Loaded, Section } from "@/components/app-ui";
import { add, Figures, PartBars, Results } from "@/components/figures";
import { percent, Table, taka, usePeople } from "@/components/finance";
import { InvestmentTable } from "@/components/investment";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { ReportPayment } from "@/components/report-payment";
import { Tabs } from "@/components/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useIds } from "@/lib/path";
import { useFundActions, Withdraw } from "./actions";

export default function Page() {
  const { itemId: poolId } = useIds();
  const fund = useOrgQuery(`/funds/${poolId}`, fundDetailsSchema);
  useItemTitle(fund.data?.name);
  return <Loaded query={fund}>{(f) => <Details fund={f} />}</Loaded>;
}

function Details({ fund: f }: { fund: z.output<typeof fundDetailsSchema> }) {
  const { can } = useOrganization();
  const actions = useFundActions(f);
  return (
    <>
      <Summary fund={f} />
      <Tabs
        label={f.name}
        tabs={[
          { value: "holders", label: "Holders", content: <Holders fund={f} /> },
          { value: "investments", label: "Investments", content: <Section title="Investments">{f.investments.length > 0 ? <InvestmentTable investments={f.investments} /> : <Empty>{can("investment.create") ? "This fund has not invested yet. Create an investment on the Investments page and choose this fund." : "This fund has not invested yet."}</Empty>}</Section> },
          ...(actions ? [{ value: "actions", label: "Actions", content: actions }] : []),
        ]}
      />
    </>
  );
}

function Summary({ fund: f }: { fund: Fund }) {
  const { can } = useOrganization();
  const people = usePeople();
  return (
    <>
      {f.blocked && (
        <Alert>
          <TriangleAlert aria-hidden className="text-warning!" />
          <AlertDescription>Units can&apos;t be bought or withdrawn now. {f.blocked}</AlertDescription>
        </Alert>
      )}
      <Card>
        <CardContent className="space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-muted-foreground text-sm">Worth now</p>
              <p className="text-4xl leading-tight font-semibold tracking-tight break-words sm:text-5xl">{taka(f.netAssets)}</p>
              <div className="flex flex-wrap gap-2 pt-2">
                <Badge variant="outline">{f.kind === "fund" ? "Fund" : "Individual investment"}</Badge>
                <Badge variant="outline">{f.ownershipMode === "dynamic" ? "Shares follow the money" : "Fixed shares"}</Badge>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {can("contribution.create") && people.length > 0 && <ReportPayment poolId={f.id} ownershipMode={f.ownershipMode} variant="default" size="default" icon={ArrowDownToLine} />}
              <Withdraw fund={f} />
            </div>
          </div>
          <div className="border-t pt-6">
            <Figures
              items={[
                { label: "Cash", value: taka(f.cash) },
                { label: "Capital paid in", value: taka(f.capital) },
                { label: "Profit that can be shared", value: taka(f.distributable), note: "Realized, and not shared yet" },
              ]}
            />
          </div>
        </CardContent>
      </Card>
      <Results realized={taka(f.realizedProfit)} paper={taka(f.paperChange)} />
    </>
  );
}

function Holders({ fund: f }: { fund: z.output<typeof fundDetailsSchema> }) {
  const holding = f.holders.filter((h) => h.units !== "0").sort((a, b) => (BigInt(b.units) > BigInt(a.units) ? 1 : -1));
  const total = (key: "units" | "capital" | "committed" | "paid" | "outstanding") => add(f.holders.map((h) => h[key])).toString();
  return (
    <Section title="Who holds what">
      <p className="text-muted-foreground text-sm">{formatUnits(f.totalUnits)} units in total. A person&apos;s part is their units out of all units.</p>
      {f.holders.length === 0 ? (
        <Empty>Nobody holds units yet. They appear when the first payment is confirmed.</Empty>
      ) : (
        <>
          {holding.length > 1 && holding.length <= 12 && <PartBars whole={f.totalUnits} rows={holding.map((h) => ({ id: h.shareholderId, name: h.legalName, amount: h.units, text: percent(h.units, f.totalUnits) }))} />}
          <Table
            head={["Shareholder", "Units", "Part", "Capital", "Agreed to pay", "Paid", "Outstanding"]}
            keys={f.holders.map((h) => h.shareholderId)}
            rows={f.holders.map((h) => [h.legalName, formatUnits(h.units), percent(h.units, f.totalUnits), taka(h.capital), taka(h.committed), taka(h.paid), taka(h.outstanding)])}
            {...(f.holders.length > 1 && { foot: ["Together", formatUnits(total("units")), percent(total("units"), f.totalUnits), taka(total("capital")), taka(total("committed")), taka(total("paid")), taka(total("outstanding"))] })}
          />
        </>
      )}
    </Section>
  );
}
