"use client";

import { createdSchema, fundInputSchema, fundSchema, type Fund } from "@cop/contracts";
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Empty, Loaded, SaveForm } from "@/components/app-ui";
import { add, Split } from "@/components/figures";
import { Filters, matches, Pick, Search } from "@/components/filters";
import { taka } from "@/components/finance";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";

export default function Page() {
  const { organization, can } = useOrganization();
  const funds = useOrgQuery("/funds", z.array(fundSchema));
  const [text, setText] = useState("");
  const [kind, setKind] = useState("");
  const list = (funds.data ?? []).filter((f) => (!kind || f.kind === kind) && matches(f.name, text));
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        {funds.data && funds.data.length > 0 && (
          <div>
            <p className="text-muted-foreground text-sm">Worth together</p>
            <p className="text-3xl font-semibold tracking-tight break-words">{taka(add(list.map((f) => f.netAssets)).toString())}</p>
          </div>
        )}
        {can("fund.create") && (
          <PanelButton label="Create a fund" icon={Plus} variant="default" size="default">
            <p className="text-sm">A fund pools money from several shareholders and can make many investments. For one investment with its own participants, create an investment instead.</p>
            <SaveForm
              schema={fundInputSchema}
              submitLabel="Create"
              done="The fund is created. Open it to record the first payment."
              fields={[
                { name: "name", label: "Name" },
                { name: "ownershipMode", label: "Shares of the fund", hint: "This can't be changed later.", options: [{ value: "dynamic", label: "Follow the money: units are bought at today's value" }, { value: "fixed", label: "Fixed: you decide who holds how much" }] },
              ]}
              onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/funds`, createdSchema, values)}
            />
          </PanelButton>
        )}
      </div>
      {(funds.data?.length ?? 0) > 3 && (
        <Filters>
          <Search label="Find a fund" value={text} onChange={setText} />
          <Pick label="Kind" value={kind} onChange={setKind} options={[{ value: "", label: "Every kind" }, { value: "fund", label: "Funds" }, { value: "direct", label: "Individual investments" }]} />
        </Filters>
      )}
      <Loaded query={funds} empty={can("fund.create") ? "No funds yet. Create one, and the money comes together there." : "No funds you can see. A fund appears here once you agree to pay into it or hold units in it."}>
        {() => (list.length === 0 ? <Empty>No fund matches. Change the search or the kind.</Empty> : <ul className="grid gap-4 md:grid-cols-2">{list.map((f) => <FundCard key={f.id} fund={f} />)}</ul>)}
      </Loaded>
    </>
  );
}

function FundCard({ fund: f }: { fund: Fund }) {
  const { organization } = useOrganization();
  const paper = BigInt(f.paperChange) > 0n ? BigInt(f.paperChange) : 0n;
  const rest = BigInt(f.netAssets) - BigInt(f.cash) - paper;
  return (
    <li>
      <Card className="hover:border-primary/50 relative h-full transition-colors">
        <CardContent className="flex h-full flex-col gap-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg leading-snug font-semibold break-words">
                {/* The link covers the whole card. */}
                <Link href={`/organizations/${organization.id}/funds/${f.id}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-xl">{f.name}</Link>
              </h2>
              <p className="text-muted-foreground text-sm">{f.kind === "fund" ? "Fund" : "Individual investment"}, {f.ownershipMode === "dynamic" ? "shares follow the money" : "fixed shares"}</p>
            </div>
            {f.blocked ? <Badge variant="warning">Units paused</Badge> : <ArrowRight aria-hidden className="text-muted-foreground mt-1 size-4 shrink-0" />}
          </div>
          <div>
            <p className="text-3xl font-semibold tracking-tight break-words">{taka(f.netAssets)}</p>
            <p className="text-muted-foreground text-sm">worth now, with {taka(f.cash)} in cash</p>
          </div>
          <div className="mt-auto">
            <Split
              parts={[
                { label: "Cash", amount: f.cash, text: taka(f.cash), tone: "soft" },
                // The API gives the fund's debts only inside its value now.
                { label: "Investments, less debts", amount: rest.toString(), text: taka(rest.toString()), tone: "solid" },
                { label: "Gain on paper", amount: paper.toString(), text: taka(paper.toString()), tone: "paper" },
              ]}
            />
          </div>
        </CardContent>
      </Card>
    </li>
  );
}
