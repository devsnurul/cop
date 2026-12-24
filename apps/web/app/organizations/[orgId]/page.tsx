"use client";

import { announcementListSchema, dashboardSchema, shareholderSchema, type Dashboard } from "@cop/contracts";
import Link from "next/link";
import { z } from "zod";
import { formatDate, Loaded, Section } from "@/components/app-ui";
import { Bars, Columns, Trend } from "@/components/charts";
import { Facts, Table, taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { SetupChecklist } from "@/components/setup-checklist";
import { Statement } from "@/components/statement";

export default function Page() {
  const { can } = useOrganization();
  return (
    <>
      <SetupChecklist />
      <Announcements />
      <MyStatements />
      {can("report.read") && <Numbers />}
    </>
  );
}

function Announcements() {
  const announcements = useOrgQuery("/announcements", announcementListSchema);
  if (announcements.data?.length === 0) return null;
  return (
    <Section title="Announcements">
      <Loaded query={announcements}>
        {(list) => (
          <ul className="divide-y">
            {list.slice(0, 5).map((a) => (
              <li key={a.id} className="space-y-1 py-3">
                <h3 className="font-medium">{a.title}</h3>
                <p className="break-words whitespace-pre-line">{a.body}</p>
                <p className="text-muted-foreground text-sm">{a.authorName}, {formatDate(a.at)}</p>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

function MyStatements() {
  const { organization, can } = useOrganization();
  const shareholders = useOrgQuery("/shareholders", z.array(shareholderSchema), can("shareholder.read"));
  const mine = (shareholders.data ?? []).filter((s) => s.membershipId === organization.myMembershipId && s.status === "active");
  if (mine.length > 0) return mine.map((s) => <Statement key={s.id} shareholderId={s.id} />);
  if (can("report.read") || shareholders.isFetching) return null;
  return (
    <Section title="Welcome">
      <p>You are a member. What you can do here depends on the role someone gives you. A shareholder record is separate from membership.</p>
    </Section>
  );
}

const monthName = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", year: "2-digit", timeZone: "UTC" });

function Numbers() {
  const dashboard = useOrgQuery("/analytics/dashboard", dashboardSchema);
  return <Loaded query={dashboard}>{(data) => <Figures data={data} />}</Loaded>;
}

function Figures({ data: { totals: t, pendingApprovals, months, investments, risks, forecast } }: { data: Dashboard }) {
  const { organization } = useOrganization();
  const active = investments.filter((i) => i.status === "active");
  // Cash at the end of each month, worked back from the cash there is now.
  const cash = months.map((m, at) => ({ label: monthName(m.month), amounts: [months.slice(at + 1).reduce((left, later) => left - BigInt(later.cash), BigInt(t.cash)).toString()] }));
  const byCategory = new Map<string, bigint>();
  for (const i of active) byCategory.set(i.category, (byCategory.get(i.category) ?? 0n) + BigInt(i.value));
  const largestFirst = (rows: { label: string; amounts: string[] }[]) => rows.sort((a, b) => (BigInt(b.amounts[0] ?? "0") > BigInt(a.amounts[0] ?? "0") ? 1 : -1));
  return (
    <>
      <Section title="Today">
        <Facts
          items={[
            ["Assets", taka(t.assets)], ["Liabilities", taka(t.liabilities)], ["Equity", taka(t.equity)],
            ["Cash and bank", taka(t.cash)], ["Shareholder capital", taka(t.capital)], ["Owed to shareholders", taka(t.payable)],
            ["Invested, at cost", taka(t.invested)], ["Investments, value now", taka(t.investmentValue)], ["Gain on paper, not realized", taka(t.paperChange)],
            ["Realized profit", taka(t.realizedProfit)], ["Expenses", taka(t.expenses)], ["Shareholders still to pay", taka(t.outstanding)],
          ]}
        />
        {pendingApprovals > 0 && (
          <p>
            <Link href={`/organizations/${organization.id}/approvals`} className="underline underline-offset-4">
              {pendingApprovals} {pendingApprovals === 1 ? "request is" : "requests are"} waiting for a decision
            </Link>
          </p>
        )}
      </Section>
      {risks.length > 0 && (
        <Section title="Worth checking">
          <ul className="list-disc space-y-1 pl-5">{risks.map((r) => <li key={r}>{r}</li>)}</ul>
        </Section>
      )}
      <Section title="Last 12 months">
        <Columns title="Realized income and expenses (BDT)" names={["Income", "Expenses"]} rows={months.map((m) => ({ label: monthName(m.month), amounts: [m.income, m.expenses] }))} />
        <Trend title="Cash and bank at the end of each month (BDT)" name="Cash" rows={cash} />
      </Section>
      {active.length > 0 && (
        <Section title="Where the money is">
          <Bars title="Value now by category (BDT)" head="Category" name="Value now" rows={largestFirst([...byCategory].map(([label, value]) => ({ label, amounts: [value.toString()] })))} />
          <Bars title="Value now by investment, the 10 largest (BDT)" head="Investment" name="Value now" rows={largestFirst(active.map((i) => ({ label: i.name, amounts: [i.value] }))).slice(0, 10)} />
        </Section>
      )}
      <Section title="Estimate for the next three months">
        <p className="text-muted-foreground text-sm">This adds what people agreed to pay, what is owed to them, and the average profit of the last three full months. It is not a promise.</p>
        <Table head={["Month", "To come in", "To pay out", "Usual profit", "Cash at the end"]} rows={forecast.map((f) => [monthName(f.month), taka(f.expectedIn), taka(f.expectedOut), taka(f.usualProfit), taka(f.cash)])} />
      </Section>
    </>
  );
}
