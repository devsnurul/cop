"use client";

import { doneSchema, personSchema, playersSchema, teamDetailsSchema } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { Empty, Failure, Loaded, SaveForm, Section, useSave } from "@/components/app-ui";
import { EventRows, useEvents } from "@/components/events";
import { SearchSelect } from "@/components/filters";
import { BOX } from "@/components/finance";
import { notify } from "@/components/notice";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton, useClosePanel } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Facts, Table } from "@/components/ui/data";
import { callApi } from "@/lib/api";
import { useIds } from "@/lib/path";
import { teamFields, teamForm, toTeam } from "../form";

type Details = z.output<typeof teamDetailsSchema>;

export default function Page() {
  const { itemId: teamId } = useIds();
  const team = useOrgQuery(`/teams/${teamId}`, teamDetailsSchema);
  useItemTitle(team.data?.name);
  return <Loaded query={team}>{(data) => <Team team={data} />}</Loaded>;
}

function Team({ team: t }: { team: Details }) {
  const { organization, can } = useOrganization();
  const edit = (
    <PanelButton label="Edit" title="Edit the team">
      <SaveForm schema={teamForm} submitLabel="Save" done="Saved." fields={teamFields(t)} onSubmit={(values) => callApi("PUT", `/organizations/${organization.id}/teams/${t.id}`, doneSchema, toTeam(values))} />
    </PanelButton>
  );
  return (
    <>
      <Section title="Season" about={[t.sport, t.season, t.active ? "" : "Not active"].filter(Boolean).join(", ")} action={can("team.manage") ? edit : undefined}>
        <Facts items={[["Played", t.played], ["Won", t.won], ["Drawn", t.drawn], ["Lost", t.lost], ["Scored", t.scored], ["Against", t.conceded]]} />
      </Section>
      <Squad team={t} />
      {can("event.read") && <Matches teamId={t.id} />}
    </>
  );
}

function Squad({ team: t }: { team: Details }) {
  const { organization, can, canAll } = useOrganization();
  const edit = (
    <PanelButton label={t.squad.length > 0 ? "Edit squad" : "Choose players"} variant={t.squad.length > 0 ? "outline" : "default"} wide>
      <EditSquad team={t} />
    </PanelButton>
  );
  return (
    <Section title="Squad" about={t.squad.length > 0 ? `${t.squad.length} ${t.squad.length === 1 ? "player" : "players"}` : undefined} action={can("team.manage") && can("person.read") ? edit : undefined}>
      {t.squad.length === 0 ? <Empty>No players yet.</Empty> : (
        <Table
          text
          head={["Name", "Position", "Shirt"]}
          keys={t.squad.map((p) => p.personId)}
          rows={t.squad.map((p) => [
            <span key="name" className="flex flex-wrap items-center gap-2">
              {canAll("person.read") ? <Link href={`/organizations/${organization.id}/people/${p.personId}`} prefetch={false} className="font-medium underline-offset-4 hover:underline">{p.name}</Link> : <span className="font-medium">{p.name}</span>}
              {p.captain && <Badge variant="secondary">Captain</Badge>}
            </span>,
            p.position || null,
            p.shirtNo,
          ])}
        />
      )}
    </Section>
  );
}

function EditSquad({ team: t }: { team: Details }) {
  const { organization } = useOrganization();
  const people = useOrgQuery("/people", z.array(personSchema));
  const save = useSave();
  const close = useClosePanel();
  const [players, setPlayers] = useState(() => t.squad.map((p) => ({ ...p, shirtNo: p.shirtNo?.toString() ?? "" })));
  const change = (personId: string, part: Partial<(typeof players)[number]>) => setPlayers(players.map((p) => (p.personId === personId ? { ...p, ...part } : p)));
  const badShirt = (shirtNo: string) => shirtNo !== "" && !/^\d{1,3}$/.test(shirtNo);
  const store = useMutation({
    mutationFn: () => {
      const body = playersSchema.parse({ players: players.map((p) => ({ personId: p.personId, position: p.position, shirtNo: p.shirtNo === "" ? null : Number(p.shirtNo), captain: p.captain })) });
      return save(() => callApi("PUT", `/organizations/${organization.id}/teams/${t.id}/players`, doneSchema, body));
    },
    onSuccess: () => { close(); notify("The squad is saved."); },
  });
  return (
    <Loaded query={people} empty="Nobody is in the member register yet. Add people there first.">
      {(list) => {
        const free = list.filter((p) => p.status === "active" && !players.some((x) => x.personId === p.id)).sort((a, b) => a.name.localeCompare(b.name));
        return (
          <form noValidate className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!players.some((p) => badShirt(p.shirtNo))) store.mutate(); }}>
            <div className="grid max-w-md gap-1.5 text-sm">
              <label htmlFor="add-player" className="font-medium">Add a player</label>
              <SearchSelect
                id="add-player" label="Search by name, number or category" className={BOX} value="" disabled={free.length === 0 || players.length >= 100}
                onChange={(event) => {
                  const person = free.find((p) => p.id === event.target.value);
                  if (person) setPlayers([...players, { personId: person.id, name: person.name, memberNo: person.memberNo, position: "", shirtNo: "", captain: false }]);
                }}
                options={[{ value: "", label: free.length === 0 ? "Everyone is in the squad" : "Choose from the member register…" }, ...free.map((p) => ({ value: p.id, label: `${p.name} (${p.memberNo}${p.category && `, ${p.category}`})` }))]}
              />
            </div>
            {players.length === 0 && <Empty>No players chosen.</Empty>}
            <ul className="divide-y">
              {players.map((p) => (
                <li key={p.personId} className="grid grid-cols-[1fr_4.5rem_auto] items-end gap-x-3 gap-y-2 py-3 sm:grid-cols-[1.5fr_1fr_4.5rem_auto_auto]">
                  <p className="min-w-0 self-center font-medium break-words max-sm:col-span-2">{p.name}<span className="text-muted-foreground block text-xs font-normal">{p.memberNo}</span></p>
                  <Button type="button" variant="ghost" size="icon" aria-label={`Take ${p.name} out`} className="justify-self-end sm:order-last" onClick={() => setPlayers(players.filter((x) => x.personId !== p.personId))}><X aria-hidden /></Button>
                  <label className="text-muted-foreground grid min-w-0 gap-1 text-xs">Position<input className={`${BOX} text-foreground w-full text-sm`} maxLength={60} value={p.position} onChange={(event) => change(p.personId, { position: event.target.value })} /></label>
                  <label className="text-muted-foreground grid gap-1 text-xs">Shirt<input className={`${BOX} text-foreground w-full text-sm`} inputMode="numeric" maxLength={3} aria-invalid={badShirt(p.shirtNo)} value={p.shirtNo} onChange={(event) => change(p.personId, { shirtNo: event.target.value.trim() })} /></label>
                  <label className="flex h-9 items-center gap-1.5 text-sm"><input type="checkbox" checked={p.captain} onChange={(event) => setPlayers(players.map((x) => ({ ...x, captain: x.personId === p.personId && event.target.checked })))} /> Captain</label>
                </li>
              ))}
            </ul>
            {players.some((p) => badShirt(p.shirtNo)) && <p role="alert" className="text-destructive text-sm">A shirt number is a whole number, from 0 to 999.</p>}
            <Failure error={store.error} />
            <Button type="submit" className="min-w-32" disabled={store.isPending}>{store.isPending ? "Please wait…" : "Save squad"}</Button>
          </form>
        );
      }}
    </Loaded>
  );
}

function Matches({ teamId }: { teamId: string }) {
  const [now] = useState(() => Date.now());
  const events = useEvents({ from: new Date(0).toISOString(), teamId });
  return (
    <Section title="Matches">
      <Loaded query={events}>
        {(all) => {
          const played = all.filter((e) => e.kind === "match");
          const next = played.filter((e) => Date.parse(e.endsAt) > now).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
          const over = played.filter((e) => Date.parse(e.endsAt) <= now).sort((a, b) => b.startsAt.localeCompare(a.startsAt));
          if (played.length === 0) return <Empty>No matches yet. Add one on the Events page.</Empty>;
          return (
            <div className="space-y-6">
              {next.length > 0 && <div><h3 className="border-b pb-2 text-sm font-semibold">Fixtures</h3><EventRows events={next} dated /></div>}
              {over.length > 0 && <div><h3 className="border-b pb-2 text-sm font-semibold">Results</h3><EventRows events={over} dated /></div>}
            </div>
          );
        }}
      </Loaded>
    </Section>
  );
}
