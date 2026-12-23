"use client";

import { doneSchema, recoveryDecisionSchema, recoveryListSchema } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { SignedIn } from "@/components/signed-in";
import { useStepUp } from "@/components/step-up";
import { callApi } from "@/lib/api";

export default function Page() {
  return <SignedIn title="Platform administration">{() => <Recoveries />}</SignedIn>;
}

function Recoveries() {
  const stepUp = useStepUp();
  const path = "/platform/account-recoveries";
  const recoveries = useQuery({ queryKey: ["recoveries"], queryFn: () => stepUp(() => callApi("GET", path, recoveryListSchema)), retry: false });
  return (
    <Section title="2FA resets">
      <p className="text-sm">Two administrators must check the person&apos;s identity. The reset happens 72 hours after the second approval.</p>
      <Loaded query={recoveries} empty="No open requests.">
        {(list) => (
          <ul className="divide-y">
            {list.map((r) => (
              <li key={r.id} className="space-y-3 py-4">
                <h3 className="font-medium">
                  {r.userName} <span className="text-muted-foreground font-normal">{r.userEmail}</span>
                </h3>
                <p className="text-sm">
                  Asked {formatDate(r.createdAt)}. Approvals: {r.approvals} of 2.{r.availableAt && ` Resets ${formatDate(r.availableAt)}.`}
                </p>
                {r.status === "requested" && (
                  <Disclosure label="Approve">
                    <SaveForm
                      schema={recoveryDecisionSchema}
                      submitLabel="Approve"
                      done="Approved."
                      fields={[{ name: "evidenceNote", label: "How you checked the person's identity", multiline: true, hint: "Don't write document numbers here." }]}
                      onSubmit={(values) => callApi("POST", `${path}/${r.id}/approve`, doneSchema, values)}
                    />
                  </Disclosure>
                )}
                <ActionButton label="Reject" confirm="Reject this reset?" run={() => callApi("POST", `${path}/${r.id}/reject`, doneSchema)} />
              </li>
            ))}
          </ul>
        )}
      </Loaded>
    </Section>
  );
}
