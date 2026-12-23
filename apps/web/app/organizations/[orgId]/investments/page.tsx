"use client";

import { createdSchema, fundSchema, investmentSchema, memberSchema } from "@cop/contracts";
import { z } from "zod";
import { Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { chosen } from "@/components/finance";
import { InvestmentItem } from "@/components/investment";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { callApi } from "@/lib/api";
import { todayIn } from "@/lib/dates";

const form = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters."), category: z.string().trim().min(2, "Enter at least 2 characters."), poolId: z.string(),
  ownershipMode: z.enum(["dynamic", "fixed"]), managerMembershipId: z.string(), startDate: chosen("Choose a date."), expectedEndDate: z.string(),
});

export default function Page() {
  const { organization, can } = useOrganization();
  const investments = useOrgQuery("/investments", z.array(investmentSchema));
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  return (
    <Section title="Investments">
      <Loaded query={investments} empty="No investments yet.">{(list) => <ul className="divide-y">{list.map((i) => <InvestmentItem key={i.id} investment={i} />)}</ul>}</Loaded>
      {can("investment.create") && (
        <Disclosure label="Create an investment">
          <SaveForm
            schema={form}
            submitLabel="Create"
            done="Created. No money has moved yet."
            fields={[
              { name: "name", label: "Name" },
              { name: "category", label: "Category", hint: "For example, Real estate or Agriculture. Use the same words each time." },
              { name: "poolId", label: "Paid from", options: [{ value: "", label: "Its own participants (individual investment)" }, ...(funds.data ?? []).filter((f) => f.kind === "fund").map((f) => ({ value: f.id, label: f.name }))] },
              { name: "ownershipMode", label: "Shares, for an individual investment", options: [{ value: "dynamic", label: "Follow the money" }, { value: "fixed", label: "Fixed by you" }] },
              { name: "managerMembershipId", label: "Manager", options: [{ value: "", label: "Nobody" }, ...(members.data ?? []).filter((m) => m.status === "active").map((m) => ({ value: m.id, label: m.name }))] },
              { name: "startDate", label: "Starts", type: "date", value: todayIn(organization.timezone) },
              { name: "expectedEndDate", label: "Expected end", type: "date", hint: "You can leave this empty." },
            ]}
            onSubmit={(v) =>
              callApi("POST", `/organizations/${organization.id}/investments`, createdSchema, { ...v, poolId: v.poolId || null, managerMembershipId: v.managerMembershipId || null, expectedEndDate: v.expectedEndDate || null })
            }
          />
        </Disclosure>
      )}
    </Section>
  );
}
