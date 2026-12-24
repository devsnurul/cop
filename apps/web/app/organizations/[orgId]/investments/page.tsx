"use client";

import { createdSchema, fundSchema, investmentSchema, memberSchema } from "@cop/contracts";
import { Plus } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Empty, Loaded, SaveForm } from "@/components/app-ui";
import { add, Figures } from "@/components/figures";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { chosen, taka } from "@/components/finance";
import { InvestmentTable, needsValue, STATUS } from "@/components/investment";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { todayIn } from "@/lib/dates";

export default function Page() {
  const { organization, can } = useOrganization();
  const investments = useOrgQuery("/investments", z.array(investmentSchema));
  const [text, setText] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const today = todayIn(organization.timezone);
  return (
    <>
      {can("investment.create") && <div><PanelButton label="Create an investment" icon={Plus} variant="default" size="default"><Create /></PanelButton></div>}
      <Loaded query={investments} empty="No investments yet. Create one, then put money in from a fund or from its own participants.">
        {(all) => {
          const list = all.filter((i) => (!category || i.category === category) && (!status || (status === "old" ? needsValue(i, today) : i.status === status)) && matches(`${i.name} ${i.category} ${i.poolName} ${i.manager ?? ""}`, text));
          const total = (key: "cost" | "value" | "paperChange" | "realized") => taka(add(list.map((i) => i[key])).toString());
          return (
            <>
              <Filters>
                <Search label="Find an investment" value={text} onChange={setText} />
                <Pick label="Category" value={category} onChange={setCategory} options={choices("Every category", all.map((i) => ({ value: i.category, label: i.category })))} />
                <Pick label="Status" value={status} onChange={setStatus} options={[{ value: "", label: "Every status" }, ...Object.entries(STATUS).map(([value, label]) => ({ value, label })), { value: "old", label: "Needs a new valuation" }]} />
              </Filters>
              {list.length === 0 ? (
                <Empty>No investment matches. Change the search or the filters.</Empty>
              ) : (
                <Card>
                  <CardContent className="space-y-6">
                    <Figures
                      items={[
                        { label: "Value now", value: total("value"), note: `Cost ${total("cost")}` },
                        { label: "Realized result", value: total("realized"), note: "Really earned or lost" },
                        { label: "Change on paper", value: total("paperChange"), note: "Not profit yet" },
                      ]}
                    />
                    <div className="border-t pt-2"><InvestmentTable investments={list} /></div>
                  </CardContent>
                </Card>
              )}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

const form = z.object({
  name: z.string().trim().min(2, "Enter at least 2 characters."), category: z.string().trim().min(2, "Enter at least 2 characters."), poolId: z.string(),
  ownershipMode: z.enum(["dynamic", "fixed"]), managerMembershipId: z.string(), startDate: chosen("Choose a date."), expectedEndDate: z.string(),
});

function Create() {
  const { organization, can } = useOrganization();
  const funds = useOrgQuery("/funds", z.array(fundSchema), can("fund.read"));
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  return (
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
  );
}
