"use client";

import { approvalListSchema, roleSchema, type ApprovalRequest, type Role } from "@cop/contracts";
import { Check } from "lucide-react";
import { useState } from "react";
import { z } from "zod";
import { Empty, formatDate, Loaded } from "@/components/app-ui";
import { Decide } from "@/components/decide";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Delegations } from "./delegations";
import { describe, NAMES, STATUS } from "./describe";
import { Rules } from "./rules";

export default function Page() {
  const { can } = useOrganization();
  const roles = useOrgQuery("/permissions/roles", z.array(roleSchema), can("role.read")).data ?? [];
  const waiting = useOrgQuery("/approvals?status=pending", approvalListSchema).data?.length;
  return (
    <Tabs
      label="Approvals"
      tabs={[
        { value: "requests", label: "Requests", count: waiting, content: <Requests roles={roles} /> },
        ...(can("approval_policy.read") ? [{ value: "rules", label: "Rules", content: <Rules roles={roles} /> }] : []),
        { value: "delegation", label: "Delegation", content: <Delegations /> },
      ]}
    />
  );
}

function Requests({ roles }: { roles: Role[] }) {
  const [status, setStatus] = useState<ApprovalRequest["status"]>("pending");
  const [operation, setOperation] = useState("");
  const [text, setText] = useState("");
  const requests = useOrgQuery(`/approvals?status=${status}`, approvalListSchema);
  const kinds = choices("Every kind", (requests.data ?? []).map((r) => ({ value: r.operation, label: NAMES[r.operation] })));
  return (
    <>
      <Filters>
        <Search label="Find a request" value={text} onChange={setText} />
        <Pick
          label="Show"
          value={status}
          options={Object.entries(STATUS).map(([value, label]) => ({ value, label }))}
          onChange={(value) => {
            setStatus(value as ApprovalRequest["status"]);
            setOperation("");
          }}
        />
        <Pick label="Kind" value={operation} options={kinds} onChange={setOperation} />
      </Filters>
      <Loaded query={requests} empty={status === "pending" ? "Nothing is waiting for you. New requests appear here, and you get a notification." : "Nothing here."}>
        {(all) => {
          const list = all.filter((r) => (!operation || r.operation === operation) && matches(`${NAMES[r.operation]} ${r.createdByName} ${describe(r, roles)}`, text));
          if (list.length === 0) return <Empty>No request matches. Change the search or the kind.</Empty>;
          return (
            <Card>
              <CardContent>
                <ul className="divide-y">{list.map((r) => <Request key={r.id} request={r} roles={roles} />)}</ul>
              </CardContent>
            </Card>
          );
        }}
      </Loaded>
    </>
  );
}

function Request({ request, roles }: { request: ApprovalRequest; roles: Role[] }) {
  return (
    <li className="space-y-4 py-6 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-lg leading-snug font-semibold">{NAMES[request.operation]}</h2>
          <p className="text-muted-foreground text-sm">Asked by {request.createdByName}, {formatDate(request.createdAt)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {request.overdue && <Badge variant="destructive">Overdue</Badge>}
          {request.status !== "pending" && <Badge variant={request.status === "approved" ? "success" : request.status === "rejected" ? "destructive" : "outline"}>{STATUS[request.status]}</Badge>}
          {request.amount !== null && <p className="text-xl font-semibold tabular-nums"><span className="sr-only">Amount: </span>{taka(request.amount)}</p>}
        </div>
      </div>
      <p className="max-w-prose break-words">{describe(request, roles)}</p>
      <Progress request={request} roles={roles} />
      {request.decisions.length > 0 && (
        <ul className="text-muted-foreground text-sm">
          {request.decisions.map((d) => (
            <li key={d.at + d.actorName}>
              {d.decision === "approve" ? "Approved" : "Rejected"} by {d.actorName}
              {d.authorityName !== d.actorName && ` for ${d.authorityName}`}, {formatDate(d.at)}
              {d.reason && `: ${d.reason}`}
            </li>
          ))}
        </ul>
      )}
      {request.status === "pending" && <Decide request={request} about={NAMES[request.operation]} />}
    </li>
  );
}

/** One box for each step: how many people agreed, out of how many. */
function Progress({ request, roles }: { request: ApprovalRequest; roles: Role[] }) {
  return (
    <ol className="flex flex-wrap gap-2 text-sm" aria-label="Approval steps">
      {request.steps.map((step, i) => {
        const agreed = request.decisions.filter((d) => d.step === i && d.decision === "approve").length;
        const done = agreed >= step.requiredCount;
        const now = request.status === "pending" && i === request.currentStep;
        const role = roles.find((r) => r.id === step.roleId)?.name;
        return (
          <li key={i} aria-current={now ? "step" : undefined} className={cn("flex items-center gap-2 rounded-full px-3 py-1", now ? "bg-secondary text-secondary-foreground" : "bg-accent text-muted-foreground")}>
            {done && <Check aria-hidden className="text-success size-4" />}
            <span>{request.steps.length > 1 && `Step ${i + 1}: `}{agreed} of {step.requiredCount} agreed{role && `, ${role}`}</span>
          </li>
        );
      })}
    </ol>
  );
}
