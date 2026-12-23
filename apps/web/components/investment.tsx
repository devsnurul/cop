"use client";

import type { Investment } from "@cop/contracts";
import { z } from "zod";
import { Ask, chosen, Facts, percent, taka, takaText, toPoisha } from "@/components/finance";
import { useOrganization } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { formatDay, todayIn } from "@/lib/dates";

const STATUS: Record<Investment["status"], string> = { planned: "No money in it yet", active: "Active", exited: "Ended" };
const description = z.string().trim().min(3, "Describe this.");
const moneyForm = z.object({ amount: takaText, date: chosen("Choose a date."), description });
const saleForm = moneyForm.extend({ costSold: z.union([z.literal(""), takaText]) });
const valueForm = z.object({ value: takaText, valuedOn: chosen("Choose a date."), method: z.string().trim().min(3, "Say how it was valued.") });

/** Realized and on-paper results are always shown apart. */
export function InvestmentItem({ investment: i }: { investment: Investment }) {
  const { organization, can } = useOrganization();
  const today = todayIn(organization.timezone);
  const id = { investmentId: i.id };
  const money = [{ name: "amount" as const, label: "Amount (BDT)" }, { name: "date" as const, label: "Date", type: "date", value: today }, { name: "description" as const, label: "Description" }];
  const toBody = (v: z.infer<typeof moneyForm>) => ({ ...id, ...v, amount: toPoisha(v.amount) });
  return (
    <li className="space-y-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-medium">{i.name}</h3>
          <p className="text-muted-foreground text-sm">
            {i.category}. {i.poolKind === "fund" ? `In ${i.poolName}. ` : "Individual investment. "}
            {i.manager && `Managed by ${i.manager}. `}From {formatDay(i.startDate)}{i.expectedEndDate && `, expected to end ${formatDay(i.expectedEndDate)}`}.
          </p>
        </div>
        <Badge variant={i.status === "active" ? "secondary" : "outline"}>{STATUS[i.status]}</Badge>
      </div>
      <Facts
        items={[
          ["Money put in", taka(i.invested)],
          ["Cost still invested", taka(i.cost)],
          ["Value now", taka(i.value)],
          ["Realized result", taka(i.realized)],
          ["Change on paper", taka(i.paperChange)],
          ["Return on money put in", i.invested === "0" ? "None yet" : `${percent(i.realized, i.invested)} realized, ${percent(i.paperChange, i.invested)} on paper`],
        ]}
      />
      <p className="text-muted-foreground text-sm">{i.lastValued ? `Last valued ${formatDay(i.lastValued)}.` : "Not valued yet."}</p>
      {can("investment.update") && i.status !== "exited" && (
        <div className="space-y-2">
          <Ask label="Put money in" path="/investments/fund" schema={moneyForm} fields={money} toBody={toBody} />
          {i.status === "active" && (
            <>
              <Ask label="Record income" note="Rent, dividends and similar. Money from a sale goes under Record a sale." path="/investments/income" schema={moneyForm} fields={money} toBody={toBody} />
              <Ask
                label="Record a sale"
                path="/investments/sell"
                schema={saleForm}
                fields={[...money, { name: "costSold", label: "Cost of the part sold (BDT)", hint: `Leave empty if all of it was sold. The cost now is ${taka(i.cost)}.` }]}
                toBody={(v) => ({ ...toBody(v), costSold: v.costSold === "" ? null : toPoisha(v.costSold) })}
              />
              <Ask
                label="Record its value"
                path="/investments/value"
                schema={valueForm}
                fields={[{ name: "value", label: "Value (BDT)" }, { name: "valuedOn", label: "Valued on", type: "date", value: today }, { name: "method", label: "How it was valued", hint: "For example, an independent valuer's report." }]}
                toBody={(v) => ({ ...id, ...v, value: toPoisha(v.value) })}
              />
            </>
          )}
        </div>
      )}
      {can("expense.create") && i.status !== "exited" && (
        <Ask label="Record a cost of this investment" path="/expenses" schema={moneyForm} fields={money} toBody={(v) => ({ ...toBody(v), poolId: i.poolId })} />
      )}
    </li>
  );
}
