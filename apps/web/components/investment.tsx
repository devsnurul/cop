"use client";

import type { Investment } from "@cop/contracts";
import { z } from "zod";
import { Results } from "@/components/figures";
import { Ask, chosen, Facts, percent, Table, taka, takaText, toPoisha } from "@/components/finance";
import { useOrganization } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { formatDay, todayIn } from "@/lib/dates";

export const STATUS: Record<Investment["status"], string> = { planned: "No money in it yet", active: "Active", exited: "Ended" };
const description = z.string().trim().min(3, "Describe this.");
const moneyForm = z.object({ amount: takaText, date: chosen("Choose a date."), description });
const saleForm = moneyForm.extend({ costSold: z.union([z.literal(""), takaText]) });
const valueForm = z.object({ value: takaText, valuedOn: chosen("Choose a date."), method: z.string().trim().min(3, "Say how it was valued.") });

const OLD = 90;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
/** 90 days is the usual limit. An organization can choose another one, which the API doesn't tell, so the text only says how old it is. */
export const needsValue = (i: Investment, today: string) => i.status === "active" && (i.lastValued === null || daysBetween(i.lastValued, today) > OLD);

/** Realized and on-paper results are always shown apart. */
export function InvestmentTable({ investments }: { investments: Investment[] }) {
  const { organization } = useOrganization();
  const today = todayIn(organization.timezone);
  return (
    <Table
      head={["Investment", "Cost", "Value now", "Change on paper", "Realized", ""]}
      keys={investments.map((i) => i.id)}
      rows={investments.map((i) => [
        <div key="name" className="min-w-36">
          <span className="block font-medium">{i.name}</span>
          <span className="text-muted-foreground block font-normal">{i.category}, {i.poolKind === "fund" ? i.poolName : "individual"}</span>
          <Flags investment={i} today={today} />
        </div>,
        taka(i.cost), taka(i.value), <span key="paper" className="text-muted-foreground">{taka(i.paperChange)}</span>, taka(i.realized),
        <PanelButton key="open" label="Open" about={i.name} title={i.name} wide><Details investment={i} today={today} /></PanelButton>,
      ])}
    />
  );
}

function Flags({ investment: i, today }: { investment: Investment; today: string }) {
  const late = i.status === "active" && i.expectedEndDate !== null && i.expectedEndDate < today;
  const old = needsValue(i, today);
  if (i.status === "active" && !late && !old) return null;
  return (
    <span className="flex flex-wrap gap-1.5 pt-1.5">
      {i.status !== "active" && <Badge variant="outline">{STATUS[i.status]}</Badge>}
      {old && <Badge variant="warning">{i.lastValued ? `Valued ${daysBetween(i.lastValued, today)} days ago` : "Not valued yet"}</Badge>}
      {late && <Badge variant="warning">Past its expected end</Badge>}
    </span>
  );
}

function Details({ investment: i, today }: { investment: Investment; today: string }) {
  const { can } = useOrganization();
  const id = { investmentId: i.id };
  const money = [{ name: "amount" as const, label: "Amount (BDT)" }, { name: "date" as const, label: "Date", type: "date", value: today }, { name: "description" as const, label: "Description" }];
  const toBody = (v: z.infer<typeof moneyForm>) => ({ ...id, ...v, amount: toPoisha(v.amount) });
  const change = can("investment.update") && i.status !== "exited";
  const spend = can("expense.create") && i.status !== "exited";
  const active = i.status === "active";
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={active ? "success" : "outline"}>{STATUS[i.status]}</Badge>
        <p className="text-muted-foreground text-sm">
          {i.category}. {i.poolKind === "fund" ? `In ${i.poolName}. ` : "Individual investment. "}
          {i.manager && `Managed by ${i.manager}. `}From {formatDay(i.startDate)}{i.expectedEndDate && `, expected to end ${formatDay(i.expectedEndDate)}`}.
        </p>
      </div>
      <Facts items={[["Money put in", taka(i.invested)], ["Cost still invested", taka(i.cost)], ["Value now", taka(i.value)]]} />
      <Results realized={taka(i.realized)} paper={taka(i.paperChange)} />
      <p className="text-muted-foreground text-sm">
        {i.invested !== "0" && `Return on the money put in: ${percent(i.realized, i.invested)} realized, ${percent(i.paperChange, i.invested)} on paper. `}
        {i.lastValued ? `Last valued ${formatDay(i.lastValued)}.` : "Not valued yet."}
      </p>
      {(change || spend) && (
        <div className="space-y-3 border-t pt-5">
          <h3 className="font-semibold">Record something</h3>
          <p className="text-muted-foreground text-sm">Someone else must approve it before anything changes.</p>
          <div className="flex flex-wrap gap-2">
            {change && active && (
              <>
                <Ask
                  label="Record its value"
                  variant="default"
                  path="/investments/value"
                  schema={valueForm}
                  fields={[{ name: "value", label: "Value (BDT)" }, { name: "valuedOn", label: "Valued on", type: "date", value: today }, { name: "method", label: "How it was valued", hint: "For example, an independent valuer's report." }]}
                  toBody={(v) => ({ ...id, ...v, value: toPoisha(v.value) })}
                />
                <Ask label="Record income" note="Rent, dividends and similar. Money from a sale goes under Record a sale." path="/investments/income" schema={moneyForm} fields={money} toBody={toBody} />
                <Ask
                  label="Record a sale"
                  path="/investments/sell"
                  schema={saleForm}
                  fields={[...money, { name: "costSold", label: "Cost of the part sold (BDT)", hint: `Leave empty if all of it was sold. The cost now is ${taka(i.cost)}.` }]}
                  toBody={(v) => ({ ...toBody(v), costSold: v.costSold === "" ? null : toPoisha(v.costSold) })}
                />
              </>
            )}
            {change && <Ask label="Put money in" variant={active ? "outline" : "default"} path="/investments/fund" schema={moneyForm} fields={money} toBody={toBody} />}
            {spend && <Ask label="Record a cost" title="Record a cost of this investment" path="/expenses" schema={moneyForm} fields={money} toBody={(v) => ({ ...toBody(v), poolId: i.poolId })} />}
          </div>
        </div>
      )}
    </>
  );
}
