"use client";

import { decisionResultSchema, delegationSchema, doneSchema, type ApprovalRequest } from "@cop/contracts";
import { z } from "zod";
import { ActionButton, SaveForm } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { callApi } from "@/lib/api";

const rejection = z.object({ reason: z.string().trim().min(3, "Give a reason."), onBehalfOf: z.string() });

/** The creator can only withdraw. Everyone else can decide, if the API agrees. */
export function Decide({ request, about }: { request: Pick<ApprovalRequest, "id" | "operation" | "createdBy">; about?: string }) {
  const { organization, userId } = useOrganization();
  const delegations = useOrgQuery("/approvals/delegations", z.array(delegationSchema));
  const path = `/organizations/${organization.id}/approvals/${request.id}`;
  if (request.createdBy === userId) {
    return <ActionButton label="Withdraw" confirm="Withdraw this request?" run={() => callApi("POST", `${path}/cancel`, doneSchema)} />;
  }
  const decide = (body: object) => callApi("POST", `${path}/decide`, decisionResultSchema, body);
  const forOthers = (delegations.data ?? []).filter(
    (d) => d.fromMembershipId !== organization.myMembershipId && (d.operation === null || d.operation === request.operation),
  );
  return (
    <div className="flex flex-wrap items-start gap-2">
      <ActionButton label="Approve" about={about} primary confirm="Approve this request?" run={() => decide({ decision: "approve" })} />
      {forOthers.map((d) => (
        <ActionButton
          key={d.id}
          label={`Approve for ${d.fromName}`}
          confirm={`Approve this request with ${d.fromName}'s authority?`}
          run={() => decide({ decision: "approve", onBehalfOf: d.fromMembershipId })}
        />
      ))}
      <PanelButton label="Reject" about={about}>
        <SaveForm
          schema={rejection}
          submitLabel="Reject"
          done="Rejected."
          fields={[
            { name: "reason", label: "Reason", multiline: true },
            {
              name: "onBehalfOf", label: "Decide as",
              options: [{ value: "", label: "Myself" }, ...forOthers.map((d) => ({ value: d.fromMembershipId, label: `For ${d.fromName}` }))],
            },
          ]}
          onSubmit={({ reason, onBehalfOf }) => decide({ decision: "reject", reason, onBehalfOf: onBehalfOf || null })}
        />
      </PanelButton>
    </div>
  );
}
