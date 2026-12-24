"use client";

import { decisionResultSchema, type ApprovalRequest, type Operation } from "@cop/contracts";
import { useState } from "react";
import { ActionButton } from "@/components/app-ui";
import { add } from "@/components/figures";
import { taka } from "@/components/finance";
import { useOrganization } from "@/components/organization";
import { Button } from "@/components/ui/button";
import { callApi, codeOf, messageOf } from "@/lib/api";
import { describe } from "./describe";

/** The kinds that come from an uploaded file. Others change rules or shares, so each is decided on its own. */
const KINDS: Operation[] = ["contribution", "due_payment", "club_money", "journal_entry", "shareholder_registration"];

/** Which requests can be approved together: the kinds above, when someone else asked. */
export function useSeveral(shown: ApprovalRequest[]) {
  const { userId } = useOrganization();
  const [ids, setIds] = useState<string[]>([]);
  const possible = shown.filter((r) => r.status === "pending" && KINDS.includes(r.operation) && r.createdBy !== userId);
  // Only what is on the screen counts, so nobody approves something a filter hides.
  return { possible, chosen: possible.filter((r) => ids.includes(r.id)), choose: (id: string, on: boolean) => setIds(on ? [...ids, id] : ids.filter((other) => other !== id)), setIds };
}

const STOPS = ["STEP_UP_REQUIRED", "UNREACHABLE", "UNAUTHENTICATED", "MFA_REQUIRED", undefined];

export function Several({ possible, chosen, setIds }: Pick<ReturnType<typeof useSeveral>, "possible" | "chosen" | "setIds">) {
  const { organization } = useOrganization();
  const [failed, setFailed] = useState<string[]>([]);
  if (possible.length < 2 && failed.length === 0) return null;
  const run = async () => {
    const problems: string[] = [];
    // One after another, with the same checks as one at a time. One that can't be approved does not stop the others.
    for (const request of chosen) {
      try {
        await callApi("POST", `/organizations/${organization.id}/approvals/${request.id}/decide`, decisionResultSchema, { decision: "approve" });
      } catch (error) {
        if (STOPS.includes(codeOf(error))) throw error;
        problems.push(`${describe(request, [])} ${messageOf(error)}`);
      }
    }
    setFailed(problems);
    setIds([]);
  };
  const amounts = chosen.flatMap((r) => (r.amount === null ? [] : [r.amount]));
  const total = amounts.length > 0 ? taka(add(amounts).toString()) : "";
  const count = `${chosen.length} ${chosen.length === 1 ? "request" : "requests"}`;
  return (
    <div className="bg-card space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm font-medium">{chosen.length === 0 ? "Tick requests to approve them together." : `${chosen.length} chosen${total && `, ${total} together`}.`}</p>
        <Button size="sm" variant="outline" onClick={() => setIds(chosen.length === possible.length ? [] : possible.map((r) => r.id))}>{chosen.length === possible.length ? "Choose none" : `Choose all ${possible.length} shown`}</Button>
      </div>
      {chosen.length > 0 && <ActionButton key={chosen.map((r) => r.id).join()} label={`Approve ${count}`} primary confirm={`Approve ${total && `${total} in `}${count}? Check each one against the bank, the receipt or the person's papers first.`} run={run} />}
      {failed.length > 0 && (
        <div role="alert" className="text-destructive space-y-1 text-sm">
          <p className="font-medium">{failed.length} could not be approved.</p>
          <ul>{failed.map((f) => <li key={f} className="break-words">{f}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
