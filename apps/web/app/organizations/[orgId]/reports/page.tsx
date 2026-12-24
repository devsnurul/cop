"use client";

import { EXPORTS, financialStatementsSchema, fundSchema, type ExportName, type FinancialStatements } from "@cop/contracts";
import { CircleCheck, Download, Printer } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Empty, Loaded, Section } from "@/components/app-ui";
import { Figures } from "@/components/figures";
import { Pick } from "@/components/filters";
import { BOX, SOURCES, Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { downloadFile } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const NAMES: Record<ExportName, string> = {
  "trial-balance": "Trial balance", ledger: "General ledger", contributions: "Money paid in", commitments: "Agreed to pay", payouts: "Money to shareholders", distributions: "Profit shared", investments: "Investments", ownership: "Ownership", "audit-log": "Audit log",
};
const GROUPS = { operating: "Daily business", investing: "Investments", financing: "Shareholders" };

const RANGES = { year: "This year", fiscal: "This fiscal year, from July", month: "This month", "last-month": "Last month", "last-year": "Last year", custom: "Dates I choose" };
type Range = keyof typeof RANGES;
type Dates = { range: Range; from: string; to: string };
const datesSchema = z.object({ range: z.enum(["year", "fiscal", "month", "last-month", "last-year", "custom"]), from: z.string(), to: z.string() });

/** Ranges are worked out again on each visit, so "This month" is always the month it is now. */
function datesOf(range: Exclude<Range, "custom">, today: string): Dates {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
  const [from, to] = {
    year: [day(year, 1, 1), today], fiscal: [day(month >= 7 ? year : year - 1, 7, 1), today], month: [day(year, month, 1), today],
    "last-month": [day(year, month - 1, 1), day(year, month, 0)], "last-year": [day(year - 1, 1, 1), day(year - 1, 12, 31)],
  }[range] as [string, string];
  return { range, from, to };
}

function useDates() {
  const { organization } = useOrganization();
  const key = `report-dates-${organization.id}`;
  const today = todayIn(organization.timezone);
  const [dates, setDates] = useState<Dates>(() => {
    try {
      const kept = datesSchema.parse(JSON.parse(localStorage.getItem(key) ?? ""));
      return kept.range === "custom" ? kept : datesOf(kept.range, today);
    } catch {
      return datesOf("year", today);
    }
  });
  const change = (next: Dates) => {
    setDates(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // The browser blocks storage, so the dates are kept until the page closes.
    }
  };
  return { dates, change, today };
}

export default function Page() {
  const { organization, can } = useOrganization();
  const { dates, change, today } = useDates();
  const { range, from, to } = dates;
  const [poolId, setPoolId] = useState("");
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const ready = from !== "" && to !== "" && from <= to;
  const query = new URLSearchParams({ from, to, ...(poolId && { poolId }) }).toString();
  const statements = useOrgQuery(`/reports/statements?${query}`, financialStatementsSchema, ready);
  const fund = funds.data?.find((f) => f.id === poolId)?.name;
  return (
    <>
      <div className="bg-background/95 z-20 -mx-4 flex flex-wrap items-end gap-3 border-b px-4 py-3 backdrop-blur-sm sm:-mx-6 sm:px-6 md:sticky md:top-14 lg:-mx-8 lg:px-8 print:hidden">
        <Pick label="Time" value={range} options={Object.entries(RANGES).map(([value, label]) => ({ value, label }))} onChange={(value) => change(value === "custom" ? { ...dates, range: "custom" } : datesOf(value as Exclude<Range, "custom">, today))} />
        <label className="text-muted-foreground grid gap-1 text-xs max-sm:flex-1">From<input type="date" className={`${BOX} text-foreground text-sm`} value={from} onChange={(e) => change({ range: "custom", from: e.target.value, to })} /></label>
        <label className="text-muted-foreground grid gap-1 text-xs max-sm:flex-1">To<input type="date" className={`${BOX} text-foreground text-sm`} value={to} onChange={(e) => change({ range: "custom", from, to: e.target.value })} /></label>
        <Pick label="For" value={poolId} options={[{ value: "", label: "The whole organization" }, ...(funds.data ?? []).map((f) => ({ value: f.id, label: f.name }))]} onChange={setPoolId} />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" onClick={() => window.print()}><Printer aria-hidden /> <span>Print<span className="max-lg:sr-only"> or save as PDF</span></span></Button>
          {can("report.export") && ready && <PanelButton label="Download" title="Download as CSV" icon={Download} size="default"><Downloads from={from} to={to} /></PanelButton>}
        </div>
      </div>
      {ready && <p className="hidden print:block">{organization.name}. {fund ?? "The whole organization"}, {formatDay(from)} to {formatDay(to)}, in BDT</p>}
      {ready ? <Loaded query={statements}>{(data) => <Statements data={data} />}</Loaded> : <Empty>{from > to && to !== "" ? "The first date is after the last one. Change one of them." : "Choose both dates to see the statements."}</Empty>}
    </>
  );
}

function Downloads({ from, to }: { from: string; to: string }) {
  const { organization, can } = useOrganization();
  return (
    <>
      <p className="text-sm">{formatDay(from)} to {formatDay(to)}, for the whole organization. The files open in Excel. Each download is recorded in the audit log.</p>
      <ul className="divide-y">
        {EXPORTS.filter((name) => name !== "audit-log" || can("audit_log.export")).map((name) => (
          <li key={name} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
            {NAMES[name]}
            <ActionButton label="Download" about={NAMES[name]} run={() => downloadFile(`/organizations/${organization.id}/reports/export/${name}?${new URLSearchParams({ from, to }).toString()}`, `${name}-${from}-to-${to}.csv`)} />
          </li>
        ))}
      </ul>
    </>
  );
}

type Lines = { code: string; name: string; amount: string }[];
const rows = (lines: Lines) => lines.map((l) => [`${l.code} ${l.name}`, taka(l.amount)]);

function Statements({ data: { income, balance, cash, to } }: { data: FinancialStatements }) {
  const balanced = BigInt(balance.totalAssets) === BigInt(balance.totalLiabilities) + BigInt(balance.totalEquity);
  return (
    <>
      <Card>
        <CardContent>
          <Figures
            items={[
              { label: "Net profit", value: taka(income.netProfit), note: "Realized results only" },
              { label: "Total assets", value: taka(balance.totalAssets), note: `On ${formatDay(to)}` },
              { label: "Cash at the end", value: taka(cash.closing), note: `It was ${taka(cash.opening)} at the start` },
            ]}
          />
        </CardContent>
      </Card>
      <Section title="Income statement">
        <div className="grid items-start gap-8 lg:grid-cols-2 print:grid-cols-2">
          <Table head={["Income", "BDT"]} rows={rows(income.income)} />
          <Table head={["Expenses", "BDT"]} rows={rows(income.expenses)} />
        </div>
        <p className="flex flex-wrap justify-between gap-2 border-t pt-4 text-lg font-semibold"><span>Net profit</span><span className="tabular-nums">{taka(income.netProfit)}</span></p>
        <p className="text-muted-foreground text-sm">Before operating expenses, the profit was {taka(income.grossProfit)}. Only realized results are here. Changes on paper are part of equity.</p>
      </Section>
      <Section title={`Balance sheet on ${formatDay(to)}`}>
        <div className="grid items-start gap-8 lg:grid-cols-2 print:grid-cols-2">
          <Table head={["Assets", "BDT"]} rows={rows(balance.assets)} foot={["Total assets", taka(balance.totalAssets)]} />
          <div className="space-y-8">
            <Table head={["Liabilities", "BDT"]} rows={rows(balance.liabilities)} foot={["Total liabilities", taka(balance.totalLiabilities)]} />
            <Table head={["Equity", "BDT"]} rows={[...rows(balance.equity), ["Profit to date", taka(balance.profitToDate)]]} foot={["Total equity", taka(balance.totalEquity)]} />
          </div>
        </div>
        {balanced && <p className="text-success flex items-center gap-2 text-sm"><CircleCheck aria-hidden className="size-4 shrink-0" /> Assets are equal to liabilities and equity together.</p>}
      </Section>
      <Section title="Cash flow">
        <Table
          head={["Cash", "BDT"]}
          rows={[["At the start", taka(cash.opening)], ...cash.groups.flatMap((g) => g.lines.map((l) => [`${GROUPS[g.group]}: ${SOURCES[l.source] ?? l.source}`, taka(l.amount)]))]}
          foot={["At the end", taka(cash.closing)]}
        />
      </Section>
    </>
  );
}
