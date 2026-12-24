"use client";

import { doneSchema, platformOrganizationSchema, platformOverviewSchema, recoveryDecisionSchema, recoveryListSchema } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { Facts } from "@/components/finance";
import { SignedIn } from "@/components/signed-in";
import { useStepUp } from "@/components/step-up";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";
import { ServiceStatus } from "../service-status";

const reasonForm = z.object({ reason: z.string().trim().min(3, "Give a reason.") });

export default function Page() {
  return <SignedIn title="Platform administration" about="Health, organizations and 2FA resets.">{() => <><Overview /><Section title="Service status"><ServiceStatus /></Section><Organizations /><Recoveries /></>}</SignedIn>;
}

function Overview() {
  const stepUp = useStepUp();
  const overview = useQuery({ queryKey: ["platform-overview"], queryFn: () => stepUp(() => callApi("GET", "/platform/overview", platformOverviewSchema)), retry: false });
  return (
    <Section title="Overview">
      <Loaded query={overview}>
        {(o) => (
          <Facts
            items={[
              ["Organizations", o.organizations], ["People", o.users], ["Documents", `${o.documents} (${(o.storageBytes / 1024 / 1024).toFixed(1)} MB)`],
              ["Messages waiting", o.messagesWaiting], ["Oldest waiting", o.messagesWaiting === 0 ? "None" : `${o.oldestMessageMinutes} minutes`], ["Open 2FA resets", o.pendingRecoveries],
            ]}
          />
        )}
      </Loaded>
    </Section>
  );
}

function Organizations() {
  const stepUp = useStepUp();
  const path = "/platform/organizations";
  const organizations = useQuery({ queryKey: ["platform-organizations"], queryFn: () => stepUp(() => callApi("GET", path, z.array(platformOrganizationSchema))), retry: false });
  return (
    <Section title="Organizations">
      <p className="text-muted-foreground text-sm">Platform administrators can&apos;t see an organization&apos;s financial data.</p>
      <Loaded query={organizations} empty="No organizations yet.">
        {(list) => (
          <ul className="divide-y">
            {list.map((o) => {
              const suspended = o.status === "suspended";
              return (
                <li key={o.id} className="space-y-3 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium">{o.name} <span className="text-muted-foreground font-normal">{o.slug}</span></h3>
                    <Badge variant={suspended ? "destructive" : "outline"}>{suspended ? "Suspended" : "Active"}</Badge>
                  </div>
                  <p className="text-sm">{o.members} {o.members === 1 ? "member" : "members"}, since {formatDate(o.createdAt)}</p>
                  <Disclosure label={suspended ? "Activate" : "Suspend"}>
                    {!suspended && <p className="text-sm">Its members lose access until it is activated again. Nothing is deleted.</p>}
                    <SaveForm
                      schema={reasonForm}
                      submitLabel={suspended ? "Activate" : "Suspend"}
                      done="Saved."
                      fields={[{ name: "reason", label: "Reason" }]}
                      onSubmit={(values) => callApi("POST", `${path}/${o.id}/status`, doneSchema, { ...values, status: suspended ? "active" : "suspended" })}
                    />
                  </Disclosure>
                </li>
              );
            })}
          </ul>
        )}
      </Loaded>
    </Section>
  );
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
