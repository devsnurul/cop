"use client";

import { formatUnits, shareholderStatementSchema } from "@cop/contracts";
import { Loaded, Section } from "@/components/app-ui";
import { percent, Table, taka } from "@/components/finance";
import { useOrgQuery } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { formatDay } from "@/lib/dates";

const KINDS = { contribution: "Paid in", withdrawal: "Withdrawn", capital_return: "Capital returned", distribution: "Share of profit" };

/** Everything one shareholder has here. The API shows people only their own, unless their role allows more. */
export function Statement({ shareholderId }: { shareholderId: string }) {
  const statement = useOrgQuery(`/reports/shareholders/${shareholderId}`, shareholderStatementSchema);
  return (
    <Loaded query={statement}>
      {(s) => (
        <Section title={`Statement for ${s.legalName}, ${formatDay(s.date)}`}>
          {s.shares.length > 0 && <Table head={["Shares in the organization", "Shares", "Part"]} rows={s.shares.map((h) => [h.className, new Intl.NumberFormat("en-IN").format(BigInt(h.shares)), percent(h.shares, h.total)])} />}
          {s.funds.length > 0 && (
            <>
              <Table
                head={["Fund", "Units", "Part", "Worth now", "Paid out if withdrawn now"]}
                rows={s.funds.map((f) => [f.name, formatUnits(f.units), percent(f.units, f.totalUnits), taka(f.value), taka(f.withdrawable)])}
              />
              <p className="text-muted-foreground text-sm">Worth now includes gains that exist only on paper. A withdrawal pays realized value only.</p>
              <Table
                head={["Fund", "Paid in", "Still to pay", "Taken out", "Profit received"]}
                rows={s.funds.map((f) => [f.name, taka(f.contributed), taka(f.outstanding), taka(f.withdrawn), taka(f.profitPaid)])}
              />
            </>
          )}
          {s.shares.length === 0 && s.funds.length === 0 && <p className="text-muted-foreground">No shares or units yet.</p>}
          {s.movements.length > 0 && <Table head={["Money in and out", "Date", "Amount"]} rows={s.movements.map((m) => [`${KINDS[m.kind]}${m.fund ? `, ${m.fund}` : ""}${m.note ? ` (${m.note})` : ""}`, formatDay(m.date), taka(m.amount)])} />}
          <Button size="sm" variant="outline" className="print:hidden" onClick={() => window.print()}>Print or save as PDF</Button>
        </Section>
      )}
    </Loaded>
  );
}
