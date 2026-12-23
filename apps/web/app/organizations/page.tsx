"use client";

import { applicationSchema, applySchema, createdSchema, createOrganizationSchema, doneSchema, messageSchema, myOrganizationSchema, type Application } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { ApplicationMessages, APPLICATION_STATUS } from "@/components/application-messages";
import { SignedIn } from "@/components/signed-in";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

const newOrganization = createOrganizationSchema.extend({ timezone: z.string() });

export default function Page() {
  return (
    <SignedIn title="Organizations">
      {() => (
        <>
          <MyOrganizations />
          <MyApplications />
        </>
      )}
    </SignedIn>
  );
}

function MyOrganizations() {
  const organizations = useQuery({ queryKey: ["organizations"], queryFn: () => callApi("GET", "/organizations", z.array(myOrganizationSchema)) });
  return (
    <Section title="Your organizations">
      <Loaded query={organizations} empty="You don't belong to an organization yet. Create one, or apply to join below.">
        {(list) => (
          <ul className="divide-y">
            {list.map((organization) => (
              <li key={organization.id} className="flex items-center justify-between gap-4 py-3">
                <Link href={`/organizations/${organization.id}`} className="font-medium underline-offset-4 hover:underline">
                  {organization.name}
                </Link>
                {organization.status === "suspended" ? <Badge variant="destructive">Suspended</Badge> : <span className="text-muted-foreground text-sm">{organization.slug}</span>}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      <Disclosure label="Create an organization">
        <p className="text-sm">You become its owner. You need a second person with approval rights before anything can be approved.</p>
        <SaveForm
          schema={newOrganization}
          submitLabel="Create"
          done="Your organization is ready."
          fields={[
            { name: "name", label: "Name" },
            { name: "slug", label: "Short name", hint: "People use it to apply. Lowercase letters, numbers and dashes. It can't be changed later." },
            { name: "timezone", label: "Timezone", value: "Asia/Dhaka" },
          ]}
          onSubmit={(values) => callApi("POST", "/organizations", createdSchema, values)}
        />
      </Disclosure>
    </Section>
  );
}

function MyApplications() {
  const applications = useQuery({ queryKey: ["applications"], queryFn: () => callApi("GET", "/membership-applications", z.array(applicationSchema)) });
  return (
    <Section title="Your applications">
      <Loaded query={applications} empty="You have no applications.">
        {(list) => (
          <ul className="divide-y">
            {list.map((application) => (
              <li key={application.id} className="space-y-3 py-4">
                <MyApplication application={application} />
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      <Disclosure label="Apply to join an organization">
        <SaveForm
          schema={applySchema}
          submitLabel="Send application"
          done="Your application was sent."
          fields={[
            { name: "slug", label: "Short name of the organization", hint: "Ask the organization for it." },
            { name: "message", label: "Message", multiline: true },
          ]}
          onSubmit={(values) => callApi("POST", "/membership-applications", createdSchema, values)}
        />
      </Disclosure>
    </Section>
  );
}

function MyApplication({ application: a }: { application: Application }) {
  const path = `/membership-applications/${a.id}`;
  const open = a.status === "submitted" || a.status === "info_requested";
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-medium">{a.organizationName}</p>
        <Badge variant={open ? "secondary" : "outline"}>{a.status === "info_requested" ? "Waiting for your answer" : APPLICATION_STATUS[a.status]}</Badge>
      </div>
      <p className="text-muted-foreground text-sm">Sent {formatDate(a.createdAt)}</p>
      <ApplicationMessages application={a} applicantLabel="You" />
      {a.status === "info_requested" && (
        <SaveForm
          schema={messageSchema}
          submitLabel="Send answer"
          done="Your answer was sent."
          fields={[{ name: "message", label: "Your answer", multiline: true }]}
          onSubmit={(values) => callApi("POST", `${path}/answer`, doneSchema, values)}
        />
      )}
      {open && <ActionButton label="Withdraw" confirm="Withdraw this application?" run={() => callApi("POST", `${path}/withdraw`, doneSchema)} />}
    </>
  );
}
