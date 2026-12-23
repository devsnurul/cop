"use client";

import {
  approvalListSchema, createdSchema, delegationSchema, doneSchema, memberSchema, OPERATIONS, policyListSchema, roleSchema,
  type ApprovalRequest, type Operation, type Role, type Tiers,
} from "@cop/contracts";
import { useState } from "react";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { Decide } from "@/components/decide";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const NAMES: Record<Operation, string> = {
  approval_policy: "Change an approval rule",
  organization_security: "Change the 2FA rule",
  membership_application: "Accept a new member",
  shareholder_registration: "Register a shareholder",
};
const STATUS: Record<ApprovalRequest["status"], string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected", cancelled: "Withdrawn" };
const asText = (value: unknown) => (typeof value === "string" ? value : "");

function describeTiers(tiers: Tiers, roles: Role[]) {
  return tiers
    .flatMap((tier) => tier.steps)
    .map((step, i) => {
      const who = step.roleId ? `with the role ${roles.find((r) => r.id === step.roleId)?.name ?? "chosen for this step"}` : "allowed to approve it";
      const deadline = step.deadlineHours ? `, within ${step.deadlineHours} hours` : "";
      return `Step ${i + 1}: ${step.requiredCount} ${step.requiredCount === 1 ? "person" : "people"} ${who}${deadline}.`;
    })
    .join(" ");
}

function describe({ operation, payload }: ApprovalRequest, roles: Role[]): string {
  switch (operation) {
    case "membership_application":
      return `${asText(payload.applicant)}: "${asText(payload.message)}"`;
    case "shareholder_registration":
      return `${asText(payload.legalName)} (${payload.kind === "entity" ? "company or group" : "person"})`;
    case "organization_security":
      return payload.requireMfa ? "Require 2FA for every member" : "Stop requiring 2FA for every member";
    case "approval_policy":
      return `New rule for "${NAMES[payload.operation as Operation]}". ${describeTiers(payload.tiers as Tiers, roles)}`;
  }
}

export default function Page() {
  const { can } = useOrganization();
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema), can("role.read")).data ?? [];
  return (
    <>
      <Requests roles={roles} />
      {can("approval_policy.read") && <Policies roles={roles} />}
      <Delegations />
    </>
  );
}

function Requests({ roles }: { roles: Role[] }) {
  const [status, setStatus] = useState<ApprovalRequest["status"]>("pending");
  const requests = useOrgQuery(`/approvals?status=${status}`, approvalListSchema);
  return (
    <Section title="Requests">
      <label className="flex items-center gap-2 text-sm">
        Show
        <select className="bg-background h-9 rounded-md border px-2" value={status} onChange={(e) => setStatus(e.target.value as ApprovalRequest["status"])}>
          {Object.entries(STATUS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <Loaded query={requests} empty={status === "pending" ? "Nothing is waiting for you." : "Nothing here."}>
        {(list) => (
          <ul className="divide-y">
            {list.map((request) => (
              <li key={request.id} className="space-y-2 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-medium">{NAMES[request.operation]}</h3>
                  <div className="flex gap-2">
                    {request.overdue && <Badge variant="destructive">Overdue</Badge>}
                    <Badge variant="outline">
                      {request.status === "pending" && request.steps.length > 1 ? `Step ${request.currentStep + 1} of ${request.steps.length}` : STATUS[request.status]}
                    </Badge>
                  </div>
                </div>
                <p className="break-words">{describe(request, roles)}</p>
                <p className="text-muted-foreground text-sm">
                  Asked by {request.createdByName}, {formatDate(request.createdAt)}
                </p>
                <ul className="text-sm">
                  {request.decisions.map((d) => (
                    <li key={d.at + d.actorName}>
                      {d.decision === "approve" ? "Approved" : "Rejected"} by {d.actorName}
                      {d.authorityName !== d.actorName && ` for ${d.authorityName}`}, {formatDate(d.at)}
                      {d.reason && `: ${d.reason}`}
                    </li>
                  ))}
                </ul>
                {request.status === "pending" && <Decide request={request} />}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

function Policies({ roles }: { roles: Role[] }) {
  const { can } = useOrganization();
  const policies = useOrgQuery("/approvals/policies", policyListSchema);
  return (
    <Section title="Approval rules">
      <p className="text-muted-foreground text-sm">Nobody can approve their own request, and one person counts once. These two rules can&apos;t be changed.</p>
      <Loaded query={policies}>
        {(list) => (
          <ul className="divide-y">
            {list.map((policy) => (
              <li key={policy.operation} className="space-y-2 py-4">
                <h3 className="font-medium">{NAMES[policy.operation]}</h3>
                <p className="text-sm">{describeTiers(policy.tiers, roles)}</p>
                {can("approval_policy.create") && <ChangePolicy key={policy.version} operation={policy.operation} tiers={policy.tiers} roles={roles} />}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}

type Draft = { roleId: string; requiredCount: string; deadlineHours: string };
const BOX = "bg-background h-9 rounded-md border px-2";

// None of today's operations has an amount, so one list of steps is enough. Phase 5 adds amounts.
function ChangePolicy({ operation, tiers, roles }: { operation: Operation; tiers: Tiers; roles: Role[] }) {
  const { organization } = useOrganization();
  const [steps, setSteps] = useState<Draft[]>(
    (tiers.at(-1)?.steps ?? []).map((s) => ({ roleId: s.roleId ?? "", requiredCount: String(s.requiredCount), deadlineHours: s.deadlineHours ? String(s.deadlineHours) : "" })),
  );
  const change = (index: number, values: Partial<Draft>) => setSteps(steps.map((s, i) => (i === index ? { ...s, ...values } : s)));
  const send = () =>
    callApi("POST", `/organizations/${organization.id}/approvals/policies`, createdSchema, {
      operation,
      tiers: [{ upTo: null, steps: steps.map((s) => ({ roleId: s.roleId || null, requiredCount: Number(s.requiredCount), deadlineHours: s.deadlineHours ? Number(s.deadlineHours) : null })) }],
    });
  return (
    <Disclosure label="Change this rule">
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
            <button type="button" className="h-9 underline underline-offset-4" onClick={() => setSteps(steps.filter((_, at) => at !== i))}>
              Remove step {i + 1}
            </button>
          )}
        </fieldset>
      ))}
      {steps.length < 5 && (
        <button type="button" className="text-sm underline underline-offset-4" onClick={() => setSteps([...steps, { roleId: "", requiredCount: "1", deadlineHours: "" }])}>
          Add a step
        </button>
      )}
      <ActionButton label="Send for approval" confirm="Someone else must approve this under the current rule. Send it?" run={send} />
    </Disclosure>
  );
}

const newDelegation = z.object({ toMembershipId: z.string().min(1, "Choose someone."), operation: z.string(), days: z.string().regex(/^([1-9]|[1-8]\d|90)$/, "Enter 1 to 90 days.") });

function Delegations() {
  const { organization, can } = useOrganization();
  const path = `/organizations/${organization.id}/approvals/delegations`;
  const delegations = useOrgQuery("/approvals/delegations", z.array(delegationSchema));
  const members = useOrgQuery("/memberships", z.array(memberSchema), can("member.read"));
  const others = members.data?.filter((m) => m.status === "active" && m.id !== organization.myMembershipId) ?? [];
  return (
    <Section title="Deciding for someone else">
      <p className="text-muted-foreground text-sm">While you are away, someone else can decide with your authority.</p>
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
      {others.length > 0 && (
        <Disclosure label="Let someone decide for you">
          <SaveForm
            schema={newDelegation}
            submitLabel="Save"
            done="Saved."
            fields={[
              { name: "toMembershipId", label: "Person", options: [{ value: "", label: "Choose…" }, ...others.map((m) => ({ value: m.id, label: `${m.name} (${m.email})` }))] },
              { name: "operation", label: "For", options: [{ value: "", label: "Every kind of request" }, ...OPERATIONS.map((o) => ({ value: o, label: NAMES[o] }))] },
              { name: "days", label: "For how many days", numeric: true, value: "7" },
            ]}
            onSubmit={({ toMembershipId, operation, days }) => {
              const now = Date.now();
              return callApi("POST", path, createdSchema, {
                toMembershipId, operation: operation || null, startsAt: new Date(now).toISOString(), endsAt: new Date(now + Number(days) * 86_400_000).toISOString(),
              });
            }}
          />
        </Disclosure>
      )}
    </Section>
  );
}
