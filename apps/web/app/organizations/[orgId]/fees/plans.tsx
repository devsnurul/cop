"use client";

import { createdSchema, doneSchema, FEE_PERIODS, feePlanInputSchema, feePlanSchema, formatTaka, MAX_FEE, parseTaka, type FeePlan } from "@cop/contracts";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Loaded, SaveForm, Section } from "@/components/app-ui";
import { Table, taka, takaText, toPoisha } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

export const PERIODS: Record<FeePlan["period"], string> = { once: "Once", monthly: "Every month", quarterly: "Every three months", yearly: "Every year" };
const form = z.object({ name: feePlanInputSchema.shape.name, amount: takaText.refine((text) => BigInt(parseTaka(text) ?? "0") <= BigInt(MAX_FEE), "A fee can be at most one crore taka."), period: z.enum(FEE_PERIODS), state: z.enum(["on", "off"]) });

export const usePlans = () => useOrgQuery("/fee-plans", z.array(feePlanSchema));

export function Plans() {
  const { can } = useOrganization();
  const change = can("club_money.create");
  return (
    <Section title="Fee plans" about="What a fee is called, how much it is and how often it comes." action={change ? <PlanPanel /> : undefined}>
      <Loaded query={usePlans()} empty={`No fee plan yet.${change ? " Add one, such as a monthly fee. Then you can charge it." : ""}`}>
        {(plans) => (
          <Table
            text
            head={["Plan", "Amount", "How often", "Status", ...(change ? [""] : [])]}
            keys={plans.map((p) => p.id)}
            rows={plans.map((p) => [
              <span key="name" className="font-medium">{p.name}</span>, <span key="amount" className="tabular-nums">{taka(p.amount)}</span>, PERIODS[p.period],
              <Badge key="status" variant={p.active ? "success" : "outline"}>{p.active ? "In use" : "Not in use"}</Badge>,
              ...(change ? [<PlanPanel key="change" plan={p} />] : []),
            ])}
          />
        )}
      </Loaded>
    </Section>
  );
}

function PlanPanel({ plan }: { plan?: FeePlan }) {
  const { organization } = useOrganization();
  const path = `/organizations/${organization.id}/fee-plans`;
  return (
    <PanelButton label={plan ? "Change" : "Add a plan"} about={plan?.name} title={plan ? "Change this plan" : "Add a fee plan"} icon={plan ? undefined : Plus} variant={plan ? "outline" : "default"}>
      <p className="text-sm">{plan ? "Fees that were already charged keep their amount." : "Nobody is charged yet. You do that with Charge a fee."}</p>
      <SaveForm
        schema={form}
        hidden={{ state: "on" }}
        submitLabel={plan ? "Save" : "Add"}
        done={plan ? "Saved." : "Added."}
        fields={[
          { name: "name", label: "Name", value: plan?.name ?? "", ...(!plan && { hint: "Such as Monthly fee or Registration." }) },
          { name: "amount", label: "Amount for one person (BDT)", value: plan ? formatTaka(plan.amount) : "" },
          { name: "period", label: "How often", value: plan?.period ?? "monthly", ...(plan && { hint: "This can't change once the fee was charged. Add a new plan instead." }), options: FEE_PERIODS.map((value) => ({ value, label: PERIODS[value] })) },
          ...(plan ? [{ name: "state" as const, label: "Status", value: plan.active ? "on" : "off", options: [{ value: "on", label: "In use" }, { value: "off", label: "Not in use" }] }] : []),
        ]}
        onSubmit={({ state, amount, ...values }) => {
          const body = { ...values, amount: toPoisha(amount), active: state === "on" };
          return plan ? callApi("PUT", `${path}/${plan.id}`, doneSchema, body) : callApi("POST", path, createdSchema, body);
        }}
      />
    </PanelButton>
  );
}
