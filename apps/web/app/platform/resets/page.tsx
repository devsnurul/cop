"use client";

import { doneSchema, recoveryDecisionSchema, recoveryListSchema } from "@cop/contracts";
import { ActionButton, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { PanelButton } from "@/components/panel";
import { usePlatform } from "@/components/platform";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const PATH = "/platform/account-recoveries";

export default function Page() {
  const recoveries = usePlatform("/account-recoveries", recoveryListSchema);
  return (
    <Section title="Open requests" about="Two administrators must check the person's identity. 2FA is turned off 72 hours after the second approval, and the person can stop it until then.">
      <Loaded query={recoveries} empty="No open requests.">
        {(list) => (
          <ul className="divide-y">
            {list.map((r) => (
              <li key={r.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-medium">{r.userName}</h3>
                    <p className="text-muted-foreground text-sm break-all">{r.userEmail}</p>
                  </div>
                  <Badge variant="warning">{r.status === "waiting" ? "Approved, waiting 72 hours" : `${r.approvals} of 2 approvals`}</Badge>
                </div>
                <p className="text-sm">Asked {formatDate(r.createdAt)}.{r.availableAt && ` Resets ${formatDate(r.availableAt)}.`}</p>
                <div className="flex flex-wrap items-start gap-2">
                  {r.status === "requested" && (
                    <PanelButton label="Approve" about={r.userName} title={`Approve the reset for ${r.userName}`}>
                      <p className="text-sm">Check who the person is first, for example in a video call. Someone who gets this wrong gives the account away.</p>
                      <SaveForm
                        schema={recoveryDecisionSchema}
                        submitLabel="Approve"
                        done="Approved."
                        fields={[{ name: "evidenceNote", label: "How you checked the person's identity", multiline: true, hint: "At least 10 characters. Don't write document numbers here." }]}
                        onSubmit={(values) => callApi("POST", `${PATH}/${r.id}/approve`, doneSchema, values)}
                      />
                    </PanelButton>
                  )}
                  <ActionButton label="Reject" about={r.userName} confirm="Reject this reset? 2FA stays on, and the person must ask again." run={() => callApi("POST", `${PATH}/${r.id}/reject`, doneSchema)} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
