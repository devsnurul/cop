"use client";

import { createdSchema, formatTaka, parseTaka, policyListSchema, type Operation, type Role, type Tiers } from "@cop/contracts";
import { useState } from "react";
import { ActionButton, Loaded } from "@/components/app-ui";
import { Filters, matches, Search } from "@/components/filters";
import { BOX } from "@/components/finance";
import { notify } from "@/components/notice";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { describeTiers, NAMES } from "./describe";

export function Rules({ roles }: { roles: Role[] }) {
  const { can } = useOrganization();
  const policies = useOrgQuery("/approvals/policies", policyListSchema);
  const [text, setText] = useState("");
  return (
    <>
      <p className="text-muted-foreground text-sm">Nobody can approve their own request, and one person counts once. These two rules can&apos;t be changed.</p>
      <Filters><Search label="Find a rule" value={text} onChange={setText} /></Filters>
      <Card>
        <CardContent>
          <Loaded query={policies}>
            {(all) => {
              const list = all.filter((p) => matches(NAMES[p.operation], text));
              if (list.length === 0) return <p role="status" className="text-muted-foreground">No rule has these words.</p>;
              return (
                <div className="overflow-x-auto" role="region" aria-label="Approval rules" tabIndex={0}>
                  <table className="w-full min-w-xl text-left text-sm">
                    <thead className="text-muted-foreground border-b">
                      <tr>
                        <th scope="col" className="w-1/3 py-2.5 pr-6 font-medium">Request</th>
                        <th scope="col" className="py-2.5 font-medium">Who must agree</th>
                        {can("approval_policy.create") && <th scope="col" className="py-2.5"><span className="sr-only">Change</span></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((policy) => (
                        <tr key={policy.operation} className="border-b align-top last:border-0">
                          <th scope="row" className="py-3 pr-6 font-medium">{NAMES[policy.operation]}</th>
                          <td className="text-muted-foreground py-3">{describeTiers(policy.tiers, roles)}</td>
                          {can("approval_policy.create") && <td className="py-2 pl-6 text-right"><PanelButton label="Change" about={NAMES[policy.operation]} title="Change this rule" wide><ChangeRule operation={policy.operation} tiers={policy.tiers} roles={roles} /></PanelButton></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );
            }}
          </Loaded>
        </CardContent>
      </Card>
    </>
  );
}

type Draft = { roleId: string; requiredCount: string; deadlineHours: string };
type DraftTier = { upTo: string; steps: Draft[] };
const LINK = "text-sm underline underline-offset-4";
const EMPTY: Draft = { roleId: "", requiredCount: "1", deadlineHours: "" };
const HAS_AMOUNT: Operation[] = [
  "journal_entry", "journal_reversal", "capital_call", "commitment_cancel", "contribution", "unit_issue", "withdrawal", "capital_return", "payout",
  "investment_funding", "investment_income", "investment_sale", "investment_valuation", "expense", "distribution",
];

function ChangeRule({ operation, tiers: current, roles }: { operation: Operation; tiers: Tiers; roles: Role[] }) {
  const { organization } = useOrganization();
  const [tiers, setTiers] = useState<DraftTier[]>(
    current.map((t) => ({
      upTo: t.upTo ? formatTaka(t.upTo) : "",
      steps: t.steps.map((s) => ({ roleId: s.roleId ?? "", requiredCount: String(s.requiredCount), deadlineHours: s.deadlineHours ? String(s.deadlineHours) : "" })),
    })),
  );
  const close = useClosePanel();
  const change = (index: number, values: Partial<DraftTier>) => setTiers(tiers.map((t, i) => (i === index ? { ...t, ...values } : t)));
  const send = async () => {
    await callApi("POST", `/organizations/${organization.id}/approvals/policies`, createdSchema, {
      operation,
      tiers: tiers.map((t, i) => ({
        // The last one has no limit. An amount that can't be read is sent as it is, so the API refuses it.
        upTo: i === tiers.length - 1 ? null : (parseTaka(t.upTo) ?? t.upTo),
        steps: t.steps.map((s) => ({ roleId: s.roleId || null, requiredCount: Number(s.requiredCount), deadlineHours: s.deadlineHours ? Number(s.deadlineHours) : null })),
      })),
    });
    close();
    notify("Sent for approval.");
  };
  return (
    <>
      <p className="font-medium">{NAMES[operation]}</p>
      {tiers.map((tier, i) => (
        <div key={i} className="space-y-3">
          {tiers.length > 1 &&
            (i < tiers.length - 1 ? (
              <div className="flex flex-wrap items-end gap-3 text-sm">
                <label className="grid gap-1">
                  For amounts up to (BDT)
                  <input inputMode="decimal" className={`${BOX} w-40`} value={tier.upTo} onChange={(e) => change(i, { upTo: e.target.value })} />
                </label>
                <button type="button" className={`${LINK} h-9`} onClick={() => setTiers(tiers.filter((_, at) => at !== i))}>
                  Remove limit {i + 1}
                </button>
              </div>
            ) : (
              <p className="text-sm">For larger amounts</p>
            ))}
          <Steps steps={tier.steps} roles={roles} onChange={(steps) => change(i, { steps })} />
        </div>
      ))}
      {HAS_AMOUNT.includes(operation) && tiers.length < 10 && (
        <p>
          <button type="button" className={LINK} onClick={() => setTiers([...tiers.slice(0, -1), { upTo: "", steps: [EMPTY] }, ...tiers.slice(-1)])}>
            Add an amount limit
          </button>
        </p>
      )}
      <ActionButton label="Send for approval" confirm="Someone else must approve this under the current rule. Send it?" run={send} />
    </>
  );
}

function Steps({ steps, roles, onChange }: { steps: Draft[]; roles: Role[]; onChange: (steps: Draft[]) => void }) {
  const change = (index: number, values: Partial<Draft>) => onChange(steps.map((s, i) => (i === index ? { ...s, ...values } : s)));
  return (
    <>
      {steps.map((step, i) => (
        <fieldset key={i} className="flex flex-wrap items-end gap-3 text-sm">
          <legend className="font-medium">Step {i + 1}</legend>
          <label className="grid gap-1">
            People needed
            <input type="number" min={1} max={10} className={`${BOX} w-24`} value={step.requiredCount} onChange={(e) => change(i, { requiredCount: e.target.value })} />
          </label>
          <label className="grid gap-1">
            Role
            <select className={BOX} value={step.roleId} onChange={(e) => change(i, { roleId: e.target.value })}>
              <option value="">Anyone allowed to approve</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            Hours before a reminder
            <input type="number" min={1} max={720} placeholder="None" className={`${BOX} w-28`} value={step.deadlineHours} onChange={(e) => change(i, { deadlineHours: e.target.value })} />
          </label>
          {steps.length > 1 && (
            <button type="button" className="h-9 underline underline-offset-4" onClick={() => onChange(steps.filter((_, at) => at !== i))}>
              Remove step {i + 1}
            </button>
          )}
        </fieldset>
      ))}
      {steps.length < 5 && (
        <button type="button" className="text-sm underline underline-offset-4" onClick={() => onChange([...steps, EMPTY])}>
          Add a step
        </button>
      )}
    </>
  );
}
