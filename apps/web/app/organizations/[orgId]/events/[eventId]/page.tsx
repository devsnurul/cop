"use client";

import { clubEventDetailsSchema, doneSchema, personSchema, REPLIES } from "@cop/contracts";
import { useMutation } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { z } from "zod";
import { ActionButton, Empty, Failure, Loaded, SaveForm, Section, useSave } from "@/components/app-ui";
import { EVENT_KIND, EventPanel, outcome, PLACE, REPLY, useEventChange } from "@/components/events";
import { matches, Search } from "@/components/filters";
import { notify } from "@/components/notice";
import { useItemTitle, useOrganization, useOrgQuery } from "@/components/organization";
import { PanelButton } from "@/components/panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { callApi } from "@/lib/api";
import { dayIn, formatClock, formatDay, todayIn } from "@/lib/dates";
import { useIds } from "@/lib/path";
import { cn } from "@/lib/utils";

type Details = z.output<typeof clubEventDetailsSchema>;
type Person = Details["people"][number];

export default function Page() {
  const { itemId: eventId } = useIds();
  const event = useOrgQuery(`/events/${eventId}`, clubEventDetailsSchema);
  useItemTitle(event.data?.title);
  // The key starts the ticks afresh when someone moves to another event.
  return <Loaded query={event}>{(data) => <Event key={data.id} event={data} />}</Loaded>;
}

function Event({ event: e }: { event: Details }) {
  const { organization, can } = useOrganization();
  const { timezone } = organization;
  const [now] = useState(() => Date.now());
  const change = useEventChange();
  const manage = can("event.manage");
  const path = `/organizations/${organization.id}/events/${e.id}`;
  const [startDay, endDay] = [dayIn(e.startsAt, timezone), dayIn(e.endsAt, timezone)];
  const begun = startDay <= todayIn(timezone);
  const until = `${endDay === startDay ? "" : `${formatDay(endDay)}, `}${formatClock(e.endsAt, timezone)}`;
  // At a practice, the list to tick comes first.
  const canTick = manage && begun && !e.cancelled;
  const reply = !e.cancelled && Date.parse(e.endsAt) > now && <MyReply event={e} path={path} />;
  const facts: [string, ReactNode][] = [
    ["When", `${formatDay(startDay)}, ${formatClock(e.startsAt, timezone)} to ${until}`],
    ["Kind", EVENT_KIND[e.kind]],
    ...(e.match ? ([["Against", `${e.match.opponent} (${PLACE[e.match.place].toLowerCase()})`]] as [string, string][]) : []),
    ...(e.match?.competition ? ([["Competition", e.match.competition]] as [string, string][]) : []),
    ["For", e.teamId && organization.features.includes("teams") && can("team.read") ? <Link href={`/organizations/${organization.id}/teams/${e.teamId}`} prefetch={false} className="underline underline-offset-4">{e.teamName}</Link> : (e.teamName ?? "Everyone")],
    ...(e.location ? ([["Place", e.location]] as [string, string][]) : []),
  ];
  return (
    <>
      <Section title="Details" action={e.cancelled ? <Badge variant="destructive">Cancelled</Badge> : manage ? <EventPanel event={e} /> : undefined}>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words max-sm:mb-1">{value}</dd>
            </div>
          ))}
        </dl>
        {e.description && <p className="text-sm break-words whitespace-pre-line">{e.description}</p>}
        {manage && !e.cancelled && !outcome(e.match) && <ActionButton label="Cancel the event" confirm="It stays in the calendar, marked as cancelled, and people with an account are told. This can't be undone." run={() => change(() => callApi("POST", `${path}/cancel`, doneSchema))} />}
      </Section>
      {e.match && !e.cancelled && Date.parse(e.startsAt) <= now && <Result match={e.match} path={path} manage={manage} />}
      {!canTick && reply}
      {manage ? <People event={e} path={path} canTick={canTick} /> : (
        <Section title="Replies"><p className="text-sm tabular-nums">{counts(e)}{begun && e.attended > 0 && ` ${e.attended} came.`}</p></Section>
      )}
      {canTick && reply}
    </>
  );
}

const counts = (e: Details) => (e.yes + e.no + e.maybe === 0 ? "Nobody has replied yet." : `${e.yes} going, ${e.maybe} maybe, ${e.no} not going.`);

function MyReply({ event: e, path }: { event: Details; path: string }) {
  const { organization, can } = useOrganization();
  const people = useOrgQuery("/people", z.array(personSchema), can("person.read"));
  const save = useSave();
  const change = useEventChange();
  const reply = useMutation({ mutationFn: (answer: (typeof REPLIES)[number]) => change(() => save(() => callApi("POST", `${path}/reply`, doneSchema, { reply: answer }))) });
  // Without the private part it is not known who is linked. Then the API says so.
  const unlinked = people.data?.every((p) => p.private !== null && p.private.membershipId !== organization.myMembershipId) ?? false;
  const chosen = reply.isPending ? reply.variables : e.myReply;
  return (
    <Section title="Are you coming?">
      {unlinked ? (
        <p className="text-muted-foreground text-sm">Your account is not linked to a person in the member register, so you can&apos;t reply yet. Someone who keeps the register can link it.</p>
      ) : (
        <div role="group" aria-label="Your reply" className="grid max-w-md grid-cols-3 gap-2">
          {(["yes", "maybe", "no"] as const).map((r) => (
            <Button key={r} variant={chosen === r ? "default" : "outline"} aria-pressed={chosen === r} className="h-11" disabled={reply.isPending} onClick={() => reply.mutate(r)}>{REPLY[r].label}</Button>
          ))}
        </div>
      )}
      <Failure error={reply.error} />
    </Section>
  );
}

const score = z.string().regex(/^\d{1,4}$/, "Enter a whole number.");
const resultForm = z.object({ ourScore: score, theirScore: score, note: z.string() });

function Result({ match: m, path, manage }: { match: NonNullable<Details["match"]>; path: string; manage: boolean }) {
  const result = outcome(m);
  const change = useEventChange();
  const form = (
    <PanelButton label={result ? "Correct it" : "Write down the score"} title="Match result" variant={result ? "outline" : "default"}>
      <SaveForm
        schema={resultForm}
        submitLabel="Save"
        done="The result is saved."
        fields={[
          { name: "ourScore", label: "Our score", numeric: true, value: m.ourScore?.toString() ?? "" },
          { name: "theirScore", label: `Score of ${m.opponent}`, numeric: true, value: m.theirScore?.toString() ?? "" },
          { name: "note", label: "Note", multiline: true, value: m.note, hint: "Such as who scored." },
        ]}
        onSubmit={(v) => change(() => callApi("PUT", `${path}/result`, doneSchema, { ourScore: Number(v.ourScore), theirScore: Number(v.theirScore), note: v.note }))}
      />
    </PanelButton>
  );
  return (
    <Section title="Result" action={manage ? form : undefined}>
      {result ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-4xl leading-tight font-semibold tracking-tight tabular-nums">{result.score}</p>
          <Badge variant={result.variant}>{result.label}</Badge>
        </div>
      ) : <p className="text-muted-foreground text-sm">No score yet.</p>}
      {m.note && <p className="text-sm break-words whitespace-pre-line">{m.note}</p>}
    </Section>
  );
}

/** A whole-club event can have up to a thousand people, so a long list is shown in parts and has a search box. */
const AT_ONCE = 50;

/** Who replied, and from the day of the event on, who came. Ticks are kept on the page until they are saved together. */
function People({ event: e, path, canTick }: { event: Details; path: string; canTick: boolean }) {
  const save = useSave();
  const change = useEventChange();
  const [shown, setShown] = useState(AT_ONCE);
  const [ticks, setTicks] = useState<Record<string, boolean | null>>({});
  const [search, setSearch] = useState("");
  const came = (p: Person) => (p.personId in ticks ? (ticks[p.personId] ?? null) : p.attended);
  const lines = e.people.filter((p) => came(p) !== p.attended).map((p) => ({ personId: p.personId, attended: came(p) }));
  const open = e.people.filter((p) => came(p) === null);
  const store = useMutation({
    mutationFn: () => change(() => save(() => callApi("PUT", `${path}/attendance`, doneSchema, { lines }))),
    onSuccess: () => { setTicks({}); notify("Attendance is saved."); },
  });
  const tick = (p: Person, value: boolean) => setTicks({ ...ticks, [p.personId]: came(p) === value ? null : value });
  const found = e.people.filter((p) => matches(`${p.name} ${p.memberNo}`, search));
  const button = (p: Person, value: boolean) => (
    <Button variant={came(p) === value ? (value ? "default" : "destructive") : "outline"} size="icon" className="size-11" aria-pressed={came(p) === value} aria-label={`${p.name} ${value ? "came" : "did not come"}`} disabled={store.isPending} onClick={() => tick(p, value)}>
      {value ? <Check aria-hidden className="size-5" /> : <X aria-hidden className="size-5" />}
    </Button>
  );
  return (
    <Section
      title={canTick ? "Who came" : "Replies"}
      about={counts(e)}
      action={canTick && open.length > 0 && e.people.length <= AT_ONCE ? <Button variant="outline" size="sm" disabled={store.isPending} onClick={() => setTicks({ ...ticks, ...Object.fromEntries(open.map((p) => [p.personId, true])) })}>{open.length === e.people.length ? "All came" : "The rest came"}</Button> : undefined}
    >
      {e.people.length === 0 ? <Empty>{e.teamId ? "This team has no players yet. Add them on the team's page." : "Nobody is in the member register yet."}</Empty> : (
        <>
          {e.people.length > 15 && <Search label="Search by name or number" value={search} onChange={setSearch} />}
          {found.length === 0 && <Empty>Nobody matches.</Empty>}
          <ul className="divide-y">
            {found.slice(0, shown).map((p) => (
              <li key={p.personId} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium break-words">{p.name}</p>
                  <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-sm">{p.memberNo} {p.reply && <Badge variant={REPLY[p.reply].variant}>{REPLY[p.reply].label}</Badge>}</p>
                </div>
                {canTick && <>{button(p, true)}{button(p, false)}</>}
              </li>
            ))}
          </ul>
          {found.length > shown && <Button variant="outline" onClick={() => setShown(shown + AT_ONCE)}>Show more ({found.length - shown} left)</Button>}
        </>
      )}
      <Failure error={store.error} />
      {canTick && e.people.length > 0 && (
        <div className={cn("bg-card -mx-4 -mb-5 flex flex-wrap items-center justify-between gap-3 rounded-b-xl border-t px-4 py-3 sm:-mx-6 sm:-mb-6 sm:px-6", lines.length > 0 && "sticky bottom-0")}>
          <p role="status" className="text-sm tabular-nums">{e.people.filter((p) => came(p) === true).length} came, {e.people.filter((p) => came(p) === false).length} did not</p>
          <Button disabled={lines.length === 0 || store.isPending} onClick={() => store.mutate()}>{store.isPending ? "Please wait…" : "Save attendance"}</Button>
        </div>
      )}
    </Section>
  );
}
