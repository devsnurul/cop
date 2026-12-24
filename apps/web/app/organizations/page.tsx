"use client";

import { applicationSchema, applySchema, createdSchema, createOrganizationSchema, doneSchema, messageSchema, ORGANIZATION_KINDS, type Application } from "@cop/contracts";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { z } from "zod";
import { ActionButton, Disclosure, formatDate, Loaded, SaveForm, Section } from "@/components/app-ui";
import { ApplicationMessages, APPLICATION_STATUS } from "@/components/application-messages";
import { Initial } from "@/components/brand";
import { KINDS } from "@/components/organization-kind";
import { SignedIn } from "@/components/signed-in";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { useOrganizations } from "@/lib/session";

const newOrganization = createOrganizationSchema.extend({ timezone: z.string(), kind: z.enum(ORGANIZATION_KINDS, "Choose what it is.") });

export default function Page() {
  return (
    <SignedIn title="Organizations" about="The groups, clubs and associations you belong to.">
      {() => (
        <>
          <MyOrganizations />
          <div className="grid items-start gap-6 md:grid-cols-2">
            <Create />
            <Join />
          </div>
          <MyApplications />
        </>
      )}
    </SignedIn>
  );
}

function MyOrganizations() {
  const organizations = useOrganizations();
  return (
    <Loaded query={organizations} empty="You don't belong to an organization yet. Create one, or apply to join one.">
      {(list) => (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {list.map((organization) => (
            <li key={organization.id}>
              <Link href={`/organizations/${organization.id}`} prefetch={false} className="group block h-full rounded-xl">
                <Card className="group-hover:border-primary h-full flex-row items-center gap-4 px-4 transition-colors sm:px-6">
                  <Initial name={organization.name} className="size-11 text-lg" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-semibold">{organization.name}</span>
                    {organization.status === "suspended" ? <Badge variant="destructive">Suspended</Badge> : <span className="text-muted-foreground block truncate text-sm">{organization.slug}</span>}
                  </span>
                  <ArrowRight aria-hidden className="text-muted-foreground group-hover:text-primary size-5 shrink-0 transition-transform group-hover:translate-x-0.5" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Loaded>
  );
}

function Create() {
  const router = useRouter();
  return (
    <Section title="Start a new one">
      <p className="text-muted-foreground text-sm">You become its owner. You need a second person with approval rights before anything can be approved.</p>
      <Disclosure label="Create an organization">
        <SaveForm
          schema={newOrganization}
          submitLabel="Create"
          done="Your organization is ready."
          fields={[
            { name: "kind", label: "What is it?", value: "", options: KINDS },
            { name: "name", label: "Name" },
            { name: "slug", label: "Short name", hint: "People use it to apply. Lowercase letters, numbers and dashes. It can't be changed later." },
            { name: "timezone", label: "Timezone", value: "Asia/Dhaka", options: Intl.supportedValuesOf("timeZone").map((zone) => ({ value: zone, label: zone.replaceAll("_", " ") })) },
          ]}
          onSubmit={async (values) => {
            const { id } = await callApi("POST", "/organizations", createdSchema, values);
            router.push(`/organizations/${id}`);
          }}
        />
      </Disclosure>
    </Section>
  );
}

const Join = () => (
  <Section title="Join one">
    <p className="text-muted-foreground text-sm">Ask the group for its short name. Someone there reviews your application.</p>
    <Disclosure label="Apply to join">
      <SaveForm
        schema={applySchema}
        submitLabel="Send application"
        done="Your application was sent."
        fields={[
          { name: "slug", label: "Short name of the organization" },
          { name: "message", label: "Message", multiline: true, hint: "Say who you are, so they recognize you." },
        ]}
        onSubmit={(values) => callApi("POST", "/membership-applications", createdSchema, values)}
      />
    </Disclosure>
  </Section>
);

function MyApplications() {
  const applications = useQuery({ queryKey: ["applications"], queryFn: () => callApi("GET", "/membership-applications", z.array(applicationSchema)) });
  if (applications.data?.length === 0) return null;
  return (
    <Section title="Your applications">
      <Loaded query={applications}>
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
