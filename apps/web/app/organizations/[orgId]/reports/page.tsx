"use client";

import { EXPORTS, financialStatementsSchema, fundSchema, type ExportName, type FinancialStatements } from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Loaded, Section } from "@/components/app-ui";
import { BOX, SOURCES, Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { downloadFile } from "@/lib/api";
import { formatDay, todayIn } from "@/lib/dates";

const NAMES: Record<ExportName, string> = {
  "trial-balance": "Trial balance", ledger: "General ledger", contributions: "Money paid in", commitments: "Agreed to pay", payouts: "Money to shareholders", distributions: "Profit shared", investments: "Investments", ownership: "Ownership", "audit-log": "Audit log",
};
const GROUPS = { operating: "Daily business", investing: "Investments", financing: "Shareholders" };

export default function Page() {
  const { organization, can } = useOrganization();
  const [to, setTo] = useState(() => todayIn(organization.timezone));
  const [from, setFrom] = useState(() => `${todayIn(organization.timezone).slice(0, 4)}-01-01`);
  const [poolId, setPoolId] = useState("");
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const ready = from !== "" && to !== "";
  const query = new URLSearchParams({ from, to, ...(poolId && { poolId }) }).toString();
  const statements = useOrgQuery(`/reports/statements?${query}`, financialStatementsSchema, ready);
  const fund = funds.data?.find((f) => f.id === poolId)?.name;
  return (
    <>
      <div className="flex flex-wrap items-end gap-4 text-sm print:hidden">
        <label className="grid gap-1">From<input type="date" className={BOX} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="grid gap-1">To<input type="date" className={BOX} value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <label className="grid gap-1">
          For
          <select className={BOX} value={poolId} onChange={(e) => setPoolId(e.target.value)}>
            <option value="">The whole organization</option>
            {(funds.data ?? []).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </label>
        <Button size="sm" variant="outline" onClick={() => window.print()}>Print or save as PDF</Button>
      </div>
      {ready && <p className="hidden print:block">{fund ?? "The whole organization"}, {formatDay(from)} to {formatDay(to)}, in BDT</p>}
      {ready && <Loaded query={statements}>{(data) => <Statements data={data} />}</Loaded>}
      {can("report.export") && ready && (
        <div className="print:hidden">
          <Section title="Download">
            <p className="text-sm">CSV files for the dates above, for the whole organization. They open in Excel. Each download is recorded in the audit log.</p>
            <div className="flex flex-wrap gap-3">
              {EXPORTS.filter((name) => name !== "audit-log" || can("audit_log.export")).map((name) => (
                <ActionButton key={name} label={NAMES[name]} run={() => downloadFile(`/organizations/${organization.id}/reports/export/${name}?${new URLSearchParams({ from, to }).toString()}`, `${name}-${from}-to-${to}.csv`)} />
              ))}
            </div>
          </Section>
        </div>
      )}
    </>
  );
}

type Lines = { code: string; name: string; amount: string }[];
const rows = (lines: Lines) => lines.map((l) => [`${l.code} ${l.name}`, taka(l.amount)]);

function Statements({ data: { income, balance, cash, to } }: { data: FinancialStatements }) {
  return (
    <>
      <Section title="Income statement">
        <Table head={["Income", "BDT"]} rows={rows(income.income)} />
        <Table head={["Expenses", "BDT"]} rows={rows(income.expenses)} foot={["Net profit", taka(income.netProfit)]} />
        <p className="text-sm">Before operating expenses, the profit was {taka(income.grossProfit)}. Only realized results are here. Changes on paper are part of equity.</p>
      </Section>
      <Section title={`Balance sheet on ${formatDay(to)}`}>
        <Table head={["Assets", "BDT"]} rows={rows(balance.assets)} foot={["Total assets", taka(balance.totalAssets)]} />
        <Table head={["Liabilities", "BDT"]} rows={rows(balance.liabilities)} foot={["Total liabilities", taka(balance.totalLiabilities)]} />
        <Table head={["Equity", "BDT"]} rows={[...rows(balance.equity), ["Profit to date", taka(balance.profitToDate)]]} foot={["Total equity", taka(balance.totalEquity)]} />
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
