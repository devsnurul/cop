"use client";

import { approvalListSchema, roleSchema, type ApprovalRequest, type Role } from "@cop/contracts";
import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { Empty, formatDate, Loaded, Retry } from "@/components/app-ui";
import { Decide } from "@/components/decide";
import { choices, Filters, matches, Pick, Search } from "@/components/filters";
import { useDues } from "@/components/fees";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Tabs } from "@/components/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDay } from "@/lib/dates";
import { otherMoney } from "@/lib/fees";
import { cn } from "@/lib/utils";
import { Delegations } from "./delegations";
import { describe, NAMES, STATUS } from "./describe";
import { Rules } from "./rules";
import { Several, useSeveral } from "./several";

/** An uploaded file can make a hundred requests, and each one shown asks the API about its fees. */
const AT_ONCE = 20;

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
          return <List key={status} list={list} roles={roles} />;
        }}
      </Loaded>
    </>
  );
}

function List({ list, roles }: { list: ApprovalRequest[]; roles: Role[] }) {
  const [most, setMost] = useState(AT_ONCE);
  const shown = list.slice(0, most);
  const several = useSeveral(shown);
  return (
    <>
      <Several {...several} />
      <Card>
        <CardContent>
          <ul className="divide-y">
            {shown.map((r) => (
              <Request
                key={r.id} request={r} roles={roles}
                tick={several.possible.length > 1 && several.possible.includes(r) && (
                  <input type="checkbox" className="accent-primary mt-1.5 size-5 shrink-0" aria-label={`Choose ${describe(r, roles)}`} checked={several.chosen.includes(r)} onChange={(e) => several.choose(r.id, e.target.checked)} />
                )}
              />
            ))}
          </ul>
        </CardContent>
      </Card>
      {list.length > most && <Button variant="outline" onClick={() => setMost(most + AT_ONCE)}>Show more ({list.length - most} left)</Button>}
    </>
  );
}

function Request({ request, roles, tick }: { request: ApprovalRequest; roles: Role[]; tick?: ReactNode }) {
  const { can } = useOrganization();
  return (
    <li className="space-y-4 py-6 first:pt-0 last:pb-0">
      <div className="flex items-start gap-3">
        {tick}
        <div className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-6 gap-y-1">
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
      </div>
      <p className="max-w-prose break-words">{describe(request, roles)}</p>
      {request.status === "pending" && (request.operation === "due_payment" || request.operation === "due_waiver") && can("club_money.read") && <OtherMoney payload={request.payload} />}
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

/** The person who recorded a payment was warned. The one who approves it should see the same. */
function OtherMoney({ payload }: { payload: ApprovalRequest["payload"] }) {
  const query = useDues("all", payload.personId as string);
  const fees = query.data ?? [];
  const lines = (payload.lines ?? [{ dueId: payload.dueId, amount: payload.outstanding }]) as { dueId: string; amount: string }[];
  const found = otherMoney(lines, fees);
  if (query.isPending) return <p role="status" className="text-muted-foreground text-sm">Checking whether this was entered twice…</p>;
  if (query.isError) return <div role="alert" className="space-y-2"><p className="text-destructive max-w-prose text-sm">We could not check whether this was entered twice. Try again before you decide.</p><Retry query={query} /></div>;
  if (found.length === 0) return null;
  return (
    <div role="status" className="text-destructive max-w-prose space-y-1 text-sm">
      <p className="font-medium">Check that this was not entered twice.</p>
      <ul>
        {found.map((o) => {
          const fee = fees.find((f) => f.id === o.dueId);
          const parts = [o.paid !== "0" && `${taka(o.paid)} is already paid`, o.waiting !== "0" && `${taka(o.waiting)} more waits in another request`].filter(Boolean);
          return <li key={o.dueId}>{fee?.planName} from {formatDay(fee?.periodStart ?? "")}: {parts.join(", and ")}.</li>;
        })}
      </ul>
    </div>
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
