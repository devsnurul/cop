"use client";

import { createdSchema, delegationSchema, doneSchema, memberSchema, OPERATIONS } from "@cop/contracts";
import { UserRoundCheck } from "lucide-react";
import { z } from "zod";
import { ActionButton, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { callApi } from "@/lib/api";
import { isUsed, NAMES } from "./describe";

const newDelegation = z.object({ toMembershipId: z.string().min(1, "Choose someone."), operation: z.string(), days: z.string().regex(/^([1-9]|[1-8]\d|90)$/, "Enter 1 to 90 days.") });

export function Delegations() {
  const { organization, can } = useOrganization();
  const path = `/organizations/${organization.id}/approvals/delegations`;
  const delegations = useOrgQuery("/approvals/delegations", z.array(delegationSchema));
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  const others = members.data?.filter((m) => m.status === "active" && m.id !== organization.myMembershipId) ?? [];
  return (
    <Section title="Deciding for someone else">
      <p className="text-muted-foreground max-w-prose text-sm">While you are away, someone else can decide with your authority. They can never approve what they asked for themselves.</p>
      {others.length > 0 && (
        <PanelButton label="Let someone decide for you" icon={UserRoundCheck} variant="default" size="default">
          <SaveForm
            schema={newDelegation}
            submitLabel="Save"
            done="Saved."
            fields={[
              { name: "toMembershipId", label: "Person", options: [{ value: "", label: "Choose…" }, ...others.map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))] },
              { name: "operation", label: "For", options: [{ value: "", label: "Every kind of request" }, ...OPERATIONS.filter((o) => isUsed(o, organization.features)).map((o) => ({ value: o, label: NAMES[o] }))] },
              { name: "days", label: "For how many days", numeric: true, value: "7" },
            ]}
            onSubmit={({ toMembershipId, operation, days }) => {
              const now = Date.now();
              return callApi("POST", path, createdSchema, {
                toMembershipId, operation: operation || null, startsAt: new Date(now).toISOString(), endsAt: new Date(now + Number(days) * 86_400_000).toISOString(),
              });
            }}
          />
        </PanelButton>
      )}
      <Loaded query={delegations} empty="Nothing is delegated.">
        {(list) => (
          <ul className="divide-y">
            {list.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>
                  {d.toName} can decide for {d.fromName}: {d.operation ? NAMES[d.operation] : "every kind of request"}, until {formatDate(d.endsAt)}
                </span>
                {d.fromMembershipId === organization.myMembershipId && <ActionButton label="End" confirm="End this now?" run={() => callApi("DELETE", `${path}/${d.id}`, doneSchema)} />}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
