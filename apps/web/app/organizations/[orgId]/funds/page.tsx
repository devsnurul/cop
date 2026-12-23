"use client";

import { createdSchema, fundInputSchema, fundSchema } from "@cop/contracts";
import Link from "next/link";
import { z } from "zod";
import { Disclosure, Loaded, SaveForm, Section } from "@/components/app-ui";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { Badge } from "@/components/ui/badge";
import { callApi } from "@/lib/api";

export default function Page() {
  const { organization, can } = useOrganization();
  const funds = useOrgQuery("/funds", z.array(fundSchema));
  return (
    <Section title="Funds">
      <p className="text-muted-foreground text-sm">A fund pools money from several shareholders. An individual investment has its own participants and is listed here too.</p>
      <Loaded query={funds} empty="No funds you can see.">
        {(list) => (
          <ul className="divide-y">
            {list.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <Link href={`/organizations/${organization.id}/funds/${f.id}`} className="font-medium underline-offset-4 hover:underline">{f.name}</Link>
                  <p className="text-muted-foreground text-sm">Worth {taka(f.netAssets)}, of which {taka(f.cash)} is cash</p>
                </div>
                <Badge variant="outline">{f.kind === "fund" ? "Fund" : "Individual investment"}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {can("fund.create") && (
        <Disclosure label="Create a fund">
          <SaveForm
            schema={fundInputSchema}
            submitLabel="Create"
            done="Created."
            fields={[
              { name: "name", label: "Name" },
              { name: "ownershipMode", label: "Shares of the fund", hint: "This can't be changed later.", options: [{ value: "dynamic", label: "Follow the money: units are bought at today's value" }, { value: "fixed", label: "Fixed: you decide who holds how much" }] },
            ]}
            onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/funds`, createdSchema, values)}
          />
        </Disclosure>
      )}
    </Section>
  );
}
