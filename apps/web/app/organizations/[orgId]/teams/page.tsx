"use client";

import { createdSchema, teamSchema, type Team } from "@cop/contracts";
import { ArrowRight, Plus } from "lucide-react";
import Link from "next/link";
import { z } from "zod";
import { Loaded, SaveForm } from "@/components/app-ui";
import { useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { callApi } from "@/lib/api";
import { teamFields, teamForm, toTeam } from "./form";

export default function Page() {
  const { organization, can } = useOrganization();
  const teams = useOrgQuery("/teams", z.array(teamSchema));
  return (
    <>
      {can("team.manage") && (
        <div><PanelButton label="Add a team" icon={Plus} variant="default" size="default">
          <SaveForm schema={teamForm} submitLabel="Add" done="The team is added. Open it to choose its players." fields={teamFields()} onSubmit={(values) => callApi("POST", `/organizations/${organization.id}/teams`, createdSchema, toTeam(values))} />
        </PanelButton></div>
      )}
      <Loaded query={teams} empty={can("team.manage") ? "No teams yet. Add one, then pick its players from the member register." : "No teams yet."}>
        {(list) => <ul className="grid gap-4 md:grid-cols-2">{[...list].sort((a, b) => Number(b.active) - Number(a.active)).map((t) => <TeamCard key={t.id} team={t} />)}</ul>}
      </Loaded>
    </>
  );
}

function TeamCard({ team: t }: { team: Team }) {
  const { organization } = useOrganization();
  return (
    <li>
      <Card className="hover:border-primary/50 relative h-full transition-colors">
        <CardContent className="flex h-full flex-col gap-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg leading-snug font-semibold break-words">
                {/* The link covers the whole card. */}
                <Link href={`/organizations/${organization.id}/teams/${t.id}`} prefetch={false} className="after:absolute after:inset-0 after:rounded-xl">{t.name}</Link>
              </h2>
              <p className="text-muted-foreground text-sm break-words">{[t.sport, t.season].filter(Boolean).join(", ")}</p>
            </div>
            {t.active ? <ArrowRight aria-hidden className="text-muted-foreground mt-1 size-4 shrink-0" /> : <Badge variant="outline">Not active</Badge>}
          </div>
          <dl className="mt-auto grid grid-cols-4 gap-2">
            {([["Players", t.players], ["Won", t.won], ["Drawn", t.drawn], ["Lost", t.lost]] as const).map(([label, value]) => (
              <div key={label}>
                <dt className="text-muted-foreground text-sm">{label}</dt>
                <dd className="text-xl font-semibold tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </li>
  );
}
